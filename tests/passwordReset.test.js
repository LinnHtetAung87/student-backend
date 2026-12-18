import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    generateResetToken,
    hashResetToken,
    isResetTokenValid,
    requestPasswordReset,
    resetPasswordWithToken,
    RESET_TOKEN_TTL_MS,
} from '../utils/passwordReset.js';

const fakeUser = (overrides = {}) => ({
    email: 'admin@gmail.com',
    password: 'old-hash',
    saved: false,
    async save() { this.saved = true; },
    ...overrides,
});

test('generated token is random, hashed, and expires in ~60 minutes', () => {
    const a = generateResetToken();
    const b = generateResetToken();
    assert.notEqual(a.token, b.token);
    assert.equal(a.token.length, 64);
    assert.equal(a.tokenHash, hashResetToken(a.token));
    assert.notEqual(a.tokenHash, a.token);
    const ttl = a.expiresAt.getTime() - Date.now();
    assert.ok(ttl <= RESET_TOKEN_TTL_MS && ttl > RESET_TOKEN_TTL_MS - 5000);
});

test('forgot-password returns generic response for unknown email and sends nothing', async () => {
    let sent = false;
    const result = await requestPasswordReset({
        email: 'nobody@example.com',
        findUser: async () => null,
        sendResetEmail: async () => { sent = true; },
        frontendUrl: 'https://example.com',
    });
    assert.equal(result.success, true);
    assert.match(result.message, /If an account/);
    assert.equal(sent, false);
});

test('forgot-password stores only the token hash and emails the reset link', async () => {
    const user = fakeUser();
    let emailArgs;
    const result = await requestPasswordReset({
        email: 'Admin@Gmail.com',
        findUser: async (email) => (email === 'admin@gmail.com' ? user : null),
        sendResetEmail: async (args) => { emailArgs = args; },
        frontendUrl: 'https://student-frontend-three.vercel.app/',
    });
    assert.equal(result.success, true);
    assert.equal(user.saved, true);
    assert.ok(user.resetPasswordTokenHash);
    assert.ok(user.resetPasswordExpires > new Date());
    assert.equal(emailArgs.to, 'admin@gmail.com');
    const token = new URL(emailArgs.resetUrl).searchParams.get('token');
    assert.ok(token);
    assert.equal(hashResetToken(token), user.resetPasswordTokenHash);
    assert.ok(emailArgs.resetUrl.startsWith('https://student-frontend-three.vercel.app/reset-password?token='));
});

test('forgot-password still returns generic response when mail sending fails', async () => {
    const user = fakeUser();
    const result = await requestPasswordReset({
        email: 'admin@gmail.com',
        findUser: async () => user,
        sendResetEmail: async () => { throw new Error('no mail configured'); },
        frontendUrl: 'https://example.com',
    });
    assert.equal(result.success, true);
    assert.match(result.message, /If an account/);
});

test('reset with valid token changes password and clears token', async () => {
    const { token, tokenHash, expiresAt } = generateResetToken();
    const user = fakeUser({ resetPasswordTokenHash: tokenHash, resetPasswordExpires: expiresAt });
    const result = await resetPasswordWithToken({
        token,
        newPassword: 'new-secret-1',
        findUserByTokenHash: async (hash) => (hash === tokenHash ? user : null),
        hashPassword: async (pw) => `hashed:${pw}`,
    });
    assert.equal(result.success, true);
    assert.equal(user.password, 'hashed:new-secret-1');
    assert.equal(user.resetPasswordTokenHash, undefined);
    assert.equal(user.resetPasswordExpires, undefined);
    assert.equal(user.saved, true);
});

test('reset rejects expired token', async () => {
    const { token, tokenHash } = generateResetToken();
    const user = fakeUser({ resetPasswordTokenHash: tokenHash, resetPasswordExpires: new Date(Date.now() - 1000) });
    const result = await resetPasswordWithToken({
        token,
        newPassword: 'new-secret-1',
        findUserByTokenHash: async () => user,
        hashPassword: async (pw) => pw,
    });
    assert.equal(result.success, false);
    assert.equal(user.password, 'old-hash');
});

test('reset rejects invalid token and short password', async () => {
    const invalid = await resetPasswordWithToken({
        token: 'deadbeef',
        newPassword: 'new-secret-1',
        findUserByTokenHash: async () => null,
        hashPassword: async (pw) => pw,
    });
    assert.equal(invalid.success, false);

    const short = await resetPasswordWithToken({
        token: 'whatever',
        newPassword: '123',
        findUserByTokenHash: async () => fakeUser(),
        hashPassword: async (pw) => pw,
    });
    assert.equal(short.success, false);
    assert.match(short.error, /at least 6/);
});

test('isResetTokenValid handles missing fields', () => {
    assert.equal(isResetTokenValid(null, 'x'), false);
    assert.equal(isResetTokenValid(fakeUser(), 'x'), false);
    assert.equal(isResetTokenValid(fakeUser({ resetPasswordTokenHash: 'abc' }), ''), false);
});
