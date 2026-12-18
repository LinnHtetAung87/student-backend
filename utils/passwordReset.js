import crypto from 'crypto';

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 60 minutes

export const hashResetToken = (token) =>
    crypto.createHash('sha256').update(String(token)).digest('hex');

export const generateResetToken = () => {
    const token = crypto.randomBytes(32).toString('hex');
    return {
        token,
        tokenHash: hashResetToken(token),
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    };
};

export const isResetTokenValid = (user, token, now = new Date()) => {
    if (!user || !token || !user.resetPasswordTokenHash || !user.resetPasswordExpires) {
        return false;
    }
    if (new Date(user.resetPasswordExpires).getTime() <= now.getTime()) {
        return false;
    }
    const provided = Buffer.from(hashResetToken(token));
    const stored = Buffer.from(String(user.resetPasswordTokenHash));
    return provided.length === stored.length && crypto.timingSafeEqual(provided, stored);
};

/**
 * Core forgot-password logic with injectable dependencies (for tests).
 * Always resolves with the same generic result so callers cannot tell
 * whether the email belongs to an account.
 */
export const requestPasswordReset = async ({ email, findUser, sendResetEmail, frontendUrl }) => {
    const generic = { success: true, message: 'If an account with that email exists, a password reset link has been sent.' };
    if (!email || typeof email !== 'string') return generic;
    const user = await findUser(email.trim().toLowerCase());
    if (!user) return generic;
    const { token, tokenHash, expiresAt } = generateResetToken();
    user.resetPasswordTokenHash = tokenHash;
    user.resetPasswordExpires = expiresAt;
    await user.save();
    const resetUrl = `${frontendUrl.replace(/\/$/, '')}/reset-password?token=${token}`;
    try {
        await sendResetEmail({ to: user.email, resetUrl });
    } catch (error) {
        // Never leak mail failures to the caller (enumeration / probing).
        console.error('Failed to send password reset email:', error.message);
    }
    return generic;
};

/**
 * Core reset-password logic with injectable dependencies (for tests).
 */
export const resetPasswordWithToken = async ({ token, newPassword, findUserByTokenHash, hashPassword }) => {
    if (!token || !newPassword || String(newPassword).length < 6) {
        return { success: false, error: 'Password must be at least 6 characters.' };
    }
    const user = await findUserByTokenHash(hashResetToken(token));
    if (!isResetTokenValid(user, token)) {
        return { success: false, error: 'Reset link is invalid or has expired. Please request a new one.' };
    }
    user.password = await hashPassword(newPassword);
    user.resetPasswordTokenHash = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();
    return { success: true, message: 'Password has been reset. You can now log in.' };
};
