import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app.js';

// Regression: if the first MongoDB connect failed, warm serverless
// instances never retried and every query buffered 10s then 500'd
// (login "Login server error", students tab unusable).
test('API returns clean 503 when DB unavailable and retries next request', async () => {
    let calls = 0;
    const ensureDb = async () => {
        calls += 1;
        return calls === 1 ? null : {}; // fail once, then "connected"
    };
    const app = createApp({ ensureDb });
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const first = await fetch(`${base}/api/student`);
        assert.equal(first.status, 503);
        const body = await first.json();
        assert.equal(body.success, false);

        // Next request retries the connection instead of staying broken:
        // it now reaches auth middleware (401 without token, not 503/500).
        const second = await fetch(`${base}/api/student`);
        assert.equal(second.status, 401);
        assert.equal(calls, 2);

        // Health stays available even while DB is down.
        const health = await fetch(`${base}/api/health`);
        assert.equal(health.status, 200);
    } finally {
        server.close();
    }
});
