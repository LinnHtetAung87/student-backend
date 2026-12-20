import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { loadConfig, ConfigError, validateApiBaseUrl } from '../src/config.js';
import { buildRequest, apiGet, sanitize, ApiError } from '../src/apiClient.js';
import { createToolHandlers } from '../src/tools.js';

// Clearly-fake values for tests only. Real tokens come from the MCP
// client env config and must never be committed.
const FAKE_MCP_TOKEN = 'fake-test-mcp-token-'.repeat(2); // 42 chars
const FAKE_API_TOKEN = 'fakeheader.fakepayload.fakesignature';
const SERVER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'server.js');

const validEnv = (overrides = {}) => ({
    STUDENT_MCP_TOKEN: FAKE_MCP_TOKEN,
    STUDENT_API_TOKEN: FAKE_API_TOKEN,
    ...overrides,
});

// ---------- config gate ----------

test('loadConfig refuses when STUDENT_MCP_TOKEN is unset', () => {
    assert.throws(() => loadConfig({ STUDENT_API_TOKEN: FAKE_API_TOKEN }), ConfigError);
    assert.throws(() => loadConfig({}), /STUDENT_MCP_TOKEN is not set/);
});

test('loadConfig refuses a short STUDENT_MCP_TOKEN', () => {
    assert.throws(() => loadConfig(validEnv({ STUDENT_MCP_TOKEN: 'short' })), /too short/);
});

test('loadConfig refuses when STUDENT_API_TOKEN is unset or not JWT-shaped', () => {
    assert.throws(() => loadConfig({ STUDENT_MCP_TOKEN: FAKE_MCP_TOKEN }), /STUDENT_API_TOKEN is not set/);
    assert.throws(() => loadConfig(validEnv({ STUDENT_API_TOKEN: 'not-a-jwt' })), /does not look like a JWT/);
});

test('loadConfig refuses identical MCP and API tokens', () => {
    assert.throws(
        () => loadConfig({ STUDENT_MCP_TOKEN: FAKE_MCP_TOKEN, STUDENT_API_TOKEN: FAKE_MCP_TOKEN }),
        /must be different/
    );
});

test('STUDENT_MCP_TOKEN_SHA256 pin: match passes, mismatch refuses', () => {
    const digest = createHash('sha256').update(FAKE_MCP_TOKEN).digest('hex');
    assert.ok(loadConfig(validEnv({ STUDENT_MCP_TOKEN_SHA256: digest })));
    const wrong = createHash('sha256').update('some-other-token-value-0123456789').digest('hex');
    assert.throws(() => loadConfig(validEnv({ STUDENT_MCP_TOKEN_SHA256: wrong })), /does not match/);
});

test('validateApiBaseUrl enforces https except loopback, no credentials', () => {
    assert.equal(validateApiBaseUrl('https://example.com/'), 'https://example.com');
    assert.equal(validateApiBaseUrl('http://127.0.0.1:5000'), 'http://127.0.0.1:5000');
    assert.throws(() => validateApiBaseUrl('http://example.com'), ConfigError);
    assert.throws(() => validateApiBaseUrl('https://user:pass@example.com'), ConfigError);
    assert.throws(() => validateApiBaseUrl('not a url'), ConfigError);
});

test('default base URL is the live backend', () => {
    assert.equal(loadConfig(validEnv()).apiBaseUrl, 'https://student-backend-beryl.vercel.app');
});

// ---------- request building / api client (mock fetch) ----------

test('buildRequest: GET, bearer header, encoded query, no redirects', () => {
    const config = loadConfig(validEnv());
    const { url, init } = buildRequest(config, '/api/student', {
        search: 'a b&c=d',
        department: undefined,
        page: 2,
        limit: 20,
    });
    const parsed = new URL(url);
    assert.equal(parsed.origin + parsed.pathname, 'https://student-backend-beryl.vercel.app/api/student');
    assert.equal(parsed.searchParams.get('search'), 'a b&c=d');
    assert.equal(parsed.searchParams.has('department'), false);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.Authorization, `Bearer ${FAKE_API_TOKEN}`);
    assert.equal(init.redirect, 'error');
});

test('sanitize strips sensitive keys recursively', () => {
    const out = sanitize({
        success: true,
        students: [{ name: 'A', userId: { name: 'A', password: 'x', resetPasswordTokenHash: 'y' } }],
    });
    assert.deepEqual(out, { success: true, students: [{ name: 'A', userId: { name: 'A' } }] });
});

test('apiGet maps 401 to a token-free auth error', async () => {
    const config = loadConfig(validEnv());
    const mockFetch = async () => ({ ok: false, status: 401, text: async () => '{"success":false}' });
    await assert.rejects(
        () => apiGet(config, '/api/dashboard/summary', {}, mockFetch),
        (error) => {
            assert.ok(error instanceof ApiError);
            assert.match(error.message, /HTTP 401/);
            assert.ok(!error.message.includes(FAKE_API_TOKEN));
            return true;
        }
    );
});

// ---------- tool handlers (mock fetch) ----------

test('search_students builds the right URL and clamps limit', async () => {
    const config = loadConfig(validEnv());
    let seenUrl = null;
    const mockFetch = async (url) => {
        seenUrl = url;
        return { ok: true, status: 200, text: async () => '{"success":true,"students":[],"total":0}' };
    };
    const handlers = createToolHandlers(config, mockFetch);
    const result = await handlers.search_students({ search: 'linn', limit: 999, page: 0 });
    assert.equal(result.isError, undefined);
    const parsed = new URL(seenUrl);
    assert.equal(parsed.pathname, '/api/student');
    assert.equal(parsed.searchParams.get('search'), 'linn');
    assert.equal(parsed.searchParams.get('limit'), '50');
    assert.equal(parsed.searchParams.get('page'), '1');
});

test('search_students rejects a malformed department id without calling the API', async () => {
    const config = loadConfig(validEnv());
    let called = false;
    const handlers = createToolHandlers(config, async () => {
        called = true;
        throw new Error('must not be called');
    });
    const result = await handlers.search_students({ department: '../../etc' });
    assert.equal(result.isError, true);
    assert.equal(called, false);
});

test('dashboard_stats and list_departments hit their endpoints', async () => {
    const config = loadConfig(validEnv());
    const paths = [];
    const mockFetch = async (url) => {
        paths.push(new URL(url).pathname);
        return { ok: true, status: 200, text: async () => '{"success":true}' };
    };
    const handlers = createToolHandlers(config, mockFetch);
    await handlers.dashboard_stats();
    await handlers.list_departments();
    assert.deepEqual(paths, ['/api/dashboard/summary', '/api/department']);
});

// ---------- spawned server (stdio JSON-RPC) ----------

function spawnServer(env) {
    const child = spawn(process.execPath, [SERVER_PATH], {
        env: { PATH: process.env.PATH, ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const waiters = new Map();
    child.stdout.on('data', (chunk) => {
        stdout += chunk;
        for (const line of stdout.split('\n')) {
            if (!line.trim()) continue;
            try {
                const msg = JSON.parse(line);
                if (msg.id !== undefined && waiters.has(msg.id)) {
                    waiters.get(msg.id)(msg);
                    waiters.delete(msg.id);
                }
            } catch { /* partial line; ignore */ }
        }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
    let nextId = 1;
    const rpc = (method, params = {}) => {
        const id = nextId++;
        const promise = new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 10_000);
            waiters.set(id, (msg) => {
                clearTimeout(timer);
                resolve(msg);
            });
        });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        return promise;
    };
    const notify = (method, params = {}) =>
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    return { child, rpc, notify, exited, getStdout: () => stdout, getStderr: () => stderr };
}

test('server refuses to start without STUDENT_MCP_TOKEN (no stdout, exit 1)', async () => {
    const { exited, getStdout, getStderr } = spawnServer({ STUDENT_API_TOKEN: FAKE_API_TOKEN });
    assert.equal(await exited, 1);
    assert.equal(getStdout(), '');
    assert.match(getStderr(), /STUDENT_MCP_TOKEN is not set/);
});

test('server refuses to start on STUDENT_MCP_TOKEN_SHA256 mismatch', async () => {
    const wrong = createHash('sha256').update('some-other-token-value-0123456789').digest('hex');
    const { exited, getStdout, getStderr } = spawnServer(
        validEnv({ STUDENT_MCP_TOKEN_SHA256: wrong })
    );
    assert.equal(await exited, 1);
    assert.equal(getStdout(), '');
    assert.match(getStderr(), /does not match/);
});

test('initialize + tools/list + tools/call against a local mock API', async (t) => {
    const seen = [];
    const api = http.createServer((req, res) => {
        seen.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
        res.setHeader('Content-Type', 'application/json');
        if (req.url.startsWith('/api/dashboard/summary')) {
            res.end(JSON.stringify({ success: true, totalStudents: 184, totalDepartments: 20 }));
        } else {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Invalid token' }));
        }
    });
    await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
    t.after(() => api.close());
    const baseUrl = `http://127.0.0.1:${api.address().port}`;

    const { child, rpc, notify } = spawnServer(validEnv({ STUDENT_API_BASE_URL: baseUrl }));
    t.after(() => child.kill());

    const init = await rpc('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'mcp-test', version: '0.0.0' },
    });
    assert.equal(init.result.serverInfo.name, 'student-app');
    notify('notifications/initialized');

    const list = await rpc('tools/list');
    const names = list.result.tools.map((tool) => tool.name).sort();
    assert.deepEqual(names, ['dashboard_stats', 'list_departments', 'search_students']);
    for (const tool of list.result.tools) {
        assert.equal(tool.annotations.readOnlyHint, true);
        assert.equal(tool.annotations.destructiveHint, false);
    }

    const stats = await rpc('tools/call', { name: 'dashboard_stats', arguments: {} });
    assert.equal(stats.result.isError, undefined);
    assert.match(stats.result.content[0].text, /"totalStudents": 184/);

    // Auth-failure path: backend 401 becomes a tool error, no data.
    const search = await rpc('tools/call', {
        name: 'search_students',
        arguments: { search: 'linn', limit: 5 },
    });
    assert.equal(search.result.isError, true);
    assert.match(search.result.content[0].text, /HTTP 401/);
    assert.ok(!search.result.content[0].text.includes(FAKE_API_TOKEN));

    assert.deepEqual(
        seen.map((r) => `${r.method} ${r.url}`),
        ['GET /api/dashboard/summary', 'GET /api/student?search=linn&page=1&limit=5']
    );
    assert.ok(seen.every((r) => r.authorization === `Bearer ${FAKE_API_TOKEN}`));
});
