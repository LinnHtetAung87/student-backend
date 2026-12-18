import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {
    startServer, request, seedAdmin, seedUser, tokenFor, hash,
    resetFakeDb, MODELS,
} from './helpers/http.js';
import { insertRaw } from './helpers/fakeDb.js';

let server; let base;
before(async () => { ({ server, base } = await startServer()); });
after(() => server.close());
beforeEach(() => resetFakeDb());

const login = (body, opts = {}) => request(base, 'POST', '/api/auth/login', { body, ...opts });

test('login succeeds with correct credentials and returns token + user', async () => {
    await seedAdmin();
    const res = await login({ email: 'admin@gmail.com', password: 'admin123' });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.ok(res.json.token);
    assert.equal(res.json.user.role, 'admin');
    assert.equal(res.json.user.email, 'admin@gmail.com');
    assert.equal(res.json.user.password, undefined);
});

test('login with wrong password returns single 401 and NO token (missing-return regression)', async () => {
    await seedAdmin();
    const res = await login({ email: 'admin@gmail.com', password: 'wrong-password' });
    assert.equal(res.status, 401);
    assert.equal(res.json.success, false);
    assert.equal(res.json.token, undefined);
});

test('login with unknown email returns same generic 401 (no enumeration, no 500)', async () => {
    await seedAdmin();
    const res = await login({ email: 'nobody@example.com', password: 'admin123' });
    assert.equal(res.status, 401);
    assert.equal(res.json.error, 'Invalid email or password');
    assert.equal(res.json.token, undefined);
});

test('login is case/whitespace-insensitive for email', async () => {
    await seedAdmin();
    for (const email of ['Admin@Gmail.com', ' ADMIN@GMAIL.COM ', 'admin@gmail.com ']) {
        const res = await login({ email, password: 'admin123' });
        assert.equal(res.status, 200, email);
    }
});

test('login works when stored email is legacy mixed-case', async () => {
    await insertRaw('User', {
        name: 'Admin', email: 'Admin@Gmail.com',
        password: await hash('admin123'), role: 'admin',
    });
    const res = await login({ email: 'admin@gmail.com', password: 'admin123' });
    assert.equal(res.status, 200);
});

test('login works when stored hash has trailing whitespace (Atlas paste)', async () => {
    await insertRaw('User', {
        name: 'Admin', email: 'admin@gmail.com',
        password: `${await hash('admin123')}\n`, role: 'admin',
    });
    const res = await login({ email: 'admin@gmail.com', password: 'admin123' });
    assert.equal(res.status, 200);
});

test('login with duplicate email documents accepts password matching any copy', async () => {
    // Simulates production duplicates: old copy with old password, newer
    // copy whose password was reset in Atlas. findOne could return either.
    await insertRaw('User', {
        name: 'Admin', email: 'admin@gmail.com',
        password: await hash('old-password'), role: 'admin',
        createAt: new Date('2025-01-01'),
    });
    await insertRaw('User', {
        name: 'Admin', email: 'admin@gmail.com',
        password: await hash('admin'), role: 'admin',
        createAt: new Date('2026-01-01'),
    });
    const res = await login({ email: 'admin@gmail.com', password: 'admin' });
    assert.equal(res.status, 200);
    assert.equal(res.json.user.role, 'admin');
    const resOld = await login({ email: 'admin@gmail.com', password: 'old-password' });
    assert.equal(resOld.status, 200);
    const resBad = await login({ email: 'admin@gmail.com', password: 'neither' });
    assert.equal(resBad.status, 401);
});

test('login validates missing fields with 400, not 500', async () => {
    await seedAdmin();
    for (const body of [{}, { email: 'admin@gmail.com' }, { password: 'x' }, { email: '', password: '' }, { email: 'admin@gmail.com', password: 123 }]) {
        const res = await login(body);
        assert.equal(res.status, 400, JSON.stringify(body));
        assert.equal(res.json.success, false);
    }
});

test('login does not mutate the stored password (no double-hash on login/verify)', async () => {
    const admin = await seedAdmin();
    const beforeHash = admin.password;
    await login({ email: 'admin@gmail.com', password: 'admin123' });
    const token = tokenFor(admin);
    await request(base, 'GET', '/api/auth/verify', { token });
    await login({ email: 'admin@gmail.com', password: 'admin123' });
    assert.equal(admin.password, beforeHash);
});

test('login is rate limited per IP', async () => {
    await seedAdmin();
    const ip = '192.0.2.55';
    let last;
    for (let i = 0; i < 31; i += 1) {
        last = await login({ email: 'admin@gmail.com', password: 'wrong' }, { ip });
    }
    assert.equal(last.status, 429);
    assert.ok(last.headers.get('retry-after'));
    // A different IP is unaffected.
    const other = await login({ email: 'admin@gmail.com', password: 'admin123' }, { ip: '192.0.2.56' });
    assert.equal(other.status, 200);
});

test('verify requires a valid Bearer token', async () => {
    const admin = await seedAdmin();
    const noHeader = await request(base, 'GET', '/api/auth/verify');
    assert.equal(noHeader.status, 401);

    const garbage = await request(base, 'GET', '/api/auth/verify', { headers: { Authorization: 'Bearer not-a-token' } });
    assert.equal(garbage.status, 401);

    const wrongScheme = await request(base, 'GET', '/api/auth/verify', { headers: { Authorization: `Token ${tokenFor(admin)}` } });
    assert.equal(wrongScheme.status, 401);

    const expired = jwt.sign({ _id: admin._id, role: 'admin' }, process.env.JWT_KEY, { expiresIn: '-1s' });
    const expiredRes = await request(base, 'GET', '/api/auth/verify', { token: expired });
    assert.equal(expiredRes.status, 401);
    assert.match(expiredRes.json.error, /expired/i);

    const wrongSecret = jwt.sign({ _id: admin._id, role: 'admin' }, 'other-secret', { expiresIn: '7d' });
    const wrongSecretRes = await request(base, 'GET', '/api/auth/verify', { token: wrongSecret });
    assert.equal(wrongSecretRes.status, 401);
});

test('verify returns sanitized user without password or reset token hash', async () => {
    const admin = await seedAdmin({ resetPasswordTokenHash: 'abc123', resetPasswordExpires: new Date(Date.now() + 60000) });
    const res = await request(base, 'GET', '/api/auth/verify', { token: tokenFor(admin) });
    assert.equal(res.status, 200);
    assert.equal(res.json.user.email, 'admin@gmail.com');
    assert.equal(res.json.user.password, undefined);
    assert.equal(res.json.user.resetPasswordTokenHash, undefined);
    assert.ok(!JSON.stringify(res.json).includes('abc123'));
});

test('verify rejects token for deleted user', async () => {
    const admin = await seedAdmin();
    const token = tokenFor(admin);
    await MODELS.User.deleteMany({});
    const res = await request(base, 'GET', '/api/auth/verify', { token });
    assert.equal(res.status, 401);
});

test('change-password (auth route) works and new password logs in', async () => {
    const admin = await seedAdmin();
    const res = await request(base, 'POST', '/api/auth/change-password', {
        token: tokenFor(admin),
        body: { oldPassword: 'admin123', newPassword: 'new-secret-1' },
    });
    assert.equal(res.status, 200);
    assert.equal((await login({ email: 'admin@gmail.com', password: 'admin123' })).status, 401);
    assert.equal((await login({ email: 'admin@gmail.com', password: 'new-secret-1' })).status, 200);
});

test('change-password via legacy setting route still works with body userId', async () => {
    const admin = await seedAdmin();
    const res = await request(base, 'PUT', '/api/setting/change-password', {
        token: tokenFor(admin),
        body: { userId: String(admin._id), oldPassword: 'admin123', newPassword: 'new-secret-1', confirmPassword: 'new-secret-1' },
    });
    assert.equal(res.status, 200);
});

test('change-password cannot change another user\'s password (IDOR regression)', async () => {
    const admin = await seedAdmin();
    const student = await seedUser({ email: 'student@example.com', password: 'student1' });
    const res = await request(base, 'PUT', '/api/setting/change-password', {
        token: tokenFor(student),
        body: { userId: String(admin._id), oldPassword: 'admin123', newPassword: 'pwned-password' },
    });
    assert.equal(res.status, 403);
    assert.equal((await login({ email: 'admin@gmail.com', password: 'admin123' })).status, 200);
});

test('change-password validates current password and new password rules', async () => {
    const admin = await seedAdmin();
    const token = tokenFor(admin);
    const wrong = await request(base, 'POST', '/api/auth/change-password', {
        token, body: { oldPassword: 'nope', newPassword: 'new-secret-1' },
    });
    assert.equal(wrong.status, 400);
    const short = await request(base, 'POST', '/api/auth/change-password', {
        token, body: { oldPassword: 'admin123', newPassword: '123' },
    });
    assert.equal(short.status, 400);
    const same = await request(base, 'POST', '/api/auth/change-password', {
        token, body: { oldPassword: 'admin123', newPassword: 'admin123' },
    });
    assert.equal(same.status, 400);
    const missing = await request(base, 'POST', '/api/auth/change-password', {
        token, body: { newPassword: 'new-secret-1' },
    });
    assert.equal(missing.status, 400);
    const unauthenticated = await request(base, 'POST', '/api/auth/change-password', {
        body: { oldPassword: 'admin123', newPassword: 'new-secret-1' },
    });
    assert.equal(unauthenticated.status, 401);
});

test('forgot-password is generic and reset flow works end to end', async () => {
    await seedAdmin();
    const unknown = await request(base, 'POST', '/api/auth/forgot-password', { body: { email: 'ghost@example.com' } });
    assert.equal(unknown.status, 200);
    assert.match(unknown.json.message, /If an account/);

    const known = await request(base, 'POST', '/api/auth/forgot-password', { body: { email: 'Admin@Gmail.com' } });
    assert.equal(known.status, 200);
    assert.equal(known.json.message, unknown.json.message);

    // Mail is not configured in tests, so grab the token hash from the store
    // and simulate the emailed token by issuing a fresh known token.
    const { generateResetToken } = await import('../utils/passwordReset.js');
    const { token, tokenHash, expiresAt } = generateResetToken();
    const adminDoc = (await MODELS.User.findOne({ email: 'admin@gmail.com' }));
    adminDoc.resetPasswordTokenHash = tokenHash;
    adminDoc.resetPasswordExpires = expiresAt;
    await adminDoc.save();

    const badToken = await request(base, 'POST', '/api/auth/reset-password', {
        body: { token: 'deadbeef', newPassword: 'brand-new-1' },
    });
    assert.equal(badToken.status, 400);

    const reset = await request(base, 'POST', '/api/auth/reset-password', {
        body: { token, newPassword: 'brand-new-1' },
    });
    assert.equal(reset.status, 200);
    assert.equal((await login({ email: 'admin@gmail.com', password: 'brand-new-1' })).status, 200);

    // Token is single-use.
    const reuse = await request(base, 'POST', '/api/auth/reset-password', {
        body: { token, newPassword: 'another-one-1' },
    });
    assert.equal(reuse.status, 400);
});

test('security headers, CORS, 404 and malformed JSON handling', async () => {
    const health = await request(base, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-powered-by'), null);

    const corsOk = await request(base, 'GET', '/api/health', {
        headers: { Origin: 'https://student-frontend-three.vercel.app' },
    });
    assert.equal(corsOk.headers.get('access-control-allow-origin'), 'https://student-frontend-three.vercel.app');

    const corsBad = await request(base, 'GET', '/api/health', {
        headers: { Origin: 'https://evil.example.com' },
    });
    assert.notEqual(corsBad.headers.get('access-control-allow-origin'), 'https://evil.example.com');

    const notFound = await request(base, 'GET', '/api/nope');
    assert.equal(notFound.status, 404);
    assert.equal(notFound.json.success, false);

    const malformed = await request(base, 'POST', '/api/auth/login', { body: '{not json' });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.json.success, false);
});

test('oversized JSON body is 413 JSON', async () => {
    const res = await request(base, 'POST', '/api/auth/login', {
        body: { email: 'a@b.c', password: 'x'.repeat(200 * 1024) },
    });
    assert.equal(res.status, 413);
    assert.equal(res.json.success, false);
});
