import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateLimit } from '../middleware/rateLimit.js';

const run = (limiter, ip) => new Promise((resolve) => {
    const headers = {};
    const req = { ip, headers: {} };
    const res = {
        setHeader: (k, v) => { headers[k] = v; },
        status(code) { this.code = code; return this; },
        json(body) { resolve({ status: this.code, body, headers }); return this; },
    };
    limiter(req, res, () => resolve({ status: 200, headers }));
});

test('rateLimit allows up to max then returns 429 with Retry-After', async () => {
    const limiter = rateLimit({ windowMs: 60000, max: 3 });
    assert.equal((await run(limiter, '1.2.3.4')).status, 200);
    assert.equal((await run(limiter, '1.2.3.4')).status, 200);
    const third = await run(limiter, '1.2.3.4');
    assert.equal(third.status, 200);
    assert.equal(third.headers['X-RateLimit-Remaining'], '0');
    const fourth = await run(limiter, '1.2.3.4');
    assert.equal(fourth.status, 429);
    assert.ok(Number(fourth.headers['Retry-After']) > 0);
    // Other IPs have their own budget.
    assert.equal((await run(limiter, '5.6.7.8')).status, 200);
});

test('rateLimit window resets', async () => {
    const limiter = rateLimit({ windowMs: 30, max: 1 });
    assert.equal((await run(limiter, '1.2.3.4')).status, 200);
    assert.equal((await run(limiter, '1.2.3.4')).status, 429);
    await new Promise(r => setTimeout(r, 40));
    assert.equal((await run(limiter, '1.2.3.4')).status, 200);
});
