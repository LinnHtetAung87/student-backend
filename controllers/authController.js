import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import bcrypt from 'bcrypt';
import { requestPasswordReset, resetPasswordWithToken } from '../utils/passwordReset.js';
import { sendPasswordResetEmail } from '../utils/mailer.js';
import { emailQuery, normalizeEmail, validateNewPassword, handleError } from '../utils/http.js';

const INVALID_CREDENTIALS = 'Invalid email or password';

const login = async (req, res) => {
    try {
        const { email, password } = req.body || {};
        if (!normalizeEmail(email) || typeof password !== 'string' || password.length === 0) {
            return res.status(400).json({ success: false, error: 'Email and password are required' });
        }
        if (!process.env.JWT_KEY) {
            console.error('JWT_KEY is not configured');
            return res.status(500).json({ success: false, error: 'Server error' });
        }

        // Case-insensitive lookup: legacy documents may store mixed-case
        // emails, and users type their email with varying case/whitespace.
        // find() (not findOne) because production may contain duplicate
        // documents for one email (email had no unique index and userSeed
        // inserted a new admin on every run). With duplicates, findOne
        // returns an arbitrary document, so a password reset applied to
        // one copy appears to "stop working". Accept the password if it
        // matches any copy, preferring the oldest matching account.
        const candidates = await User.find(emailQuery(email)).sort({ createAt: 1 });
        if (candidates.length > 1) {
            console.warn(`Login: ${candidates.length} user documents share email ${normalizeEmail(email)}; duplicates should be merged`);
        }

        let user = null;
        for (const candidate of candidates) {
            // Trim the stored hash: a hash pasted into Atlas with a
            // trailing space/newline would otherwise never match.
            const storedHash = typeof candidate.password === 'string' ? candidate.password.trim() : '';
            if (storedHash && await bcrypt.compare(password, storedHash)) {
                user = candidate;
                break;
            }
        }
        if (!user) {
            return res.status(401).json({ success: false, error: INVALID_CREDENTIALS });
        }

        const token = jwt.sign(
            { _id: user._id, role: user.role },
            process.env.JWT_KEY,
            { expiresIn: '7d', algorithm: 'HS256' }
        );
        return res.status(200).json({
            success: true,
            token,
            user: { _id: user._id, name: user.name, email: user.email, role: user.role },
        });
    } catch (error) {
        return handleError(res, error, 'Login server error');
    }
};

const verifyUser = async (req, res) => {
    const { _id, name, email, role, profileImage } = req.user || {};
    return res.status(200).json({
        success: true,
        user: { _id, name, email, role, profileImage: profileImage || '' },
    });
};

/**
 * Authenticated change-password. The account is taken from the JWT, never
 * from the request body (the old setting endpoint trusted a body userId,
 * letting any signed-in user change anyone else's password). A body userId
 * is still accepted for frontend compatibility but must match the token.
 */
const changePassword = async (req, res) => {
    try {
        const { userId, oldPassword, currentPassword, newPassword } = req.body || {};
        const current = oldPassword ?? currentPassword;
        if (userId && String(userId) !== String(req.user._id)) {
            return res.status(403).json({ success: false, error: 'You can only change your own password' });
        }
        if (typeof current !== 'string' || !current) {
            return res.status(400).json({ success: false, error: 'Current password is required' });
        }
        const passwordError = validateNewPassword(newPassword);
        if (passwordError) {
            return res.status(400).json({ success: false, error: passwordError });
        }
        if (newPassword === current) {
            return res.status(400).json({ success: false, error: 'New password must be different from the current password' });
        }

        const user = await User.findById(req.user._id);
        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }
        const storedHash = typeof user.password === 'string' ? user.password.trim() : '';
        const isMatch = storedHash ? await bcrypt.compare(current, storedHash) : false;
        if (!isMatch) {
            return res.status(400).json({ success: false, error: 'Wrong Old Password' });
        }

        const hashPassword = await bcrypt.hash(newPassword, 10);
        await User.findByIdAndUpdate(
            { _id: user._id },
            {
                $set: { password: hashPassword, updateAt: new Date() },
                // Any outstanding reset link stops working after a change.
                $unset: { resetPasswordTokenHash: 1, resetPasswordExpires: 1 },
            }
        );
        return res.status(200).json({ success: true, message: 'Password changed successfully' });
    } catch (error) {
        return handleError(res, error, 'Setting server error');
    }
};

const forgotPassword = async (req, res) => {
    try {
        const result = await requestPasswordReset({
            email: req.body?.email,
            // requestPasswordReset lowercases the email; match legacy
            // mixed-case stored emails too.
            findUser: (email) => User.findOne(emailQuery(email)),
            sendResetEmail: sendPasswordResetEmail,
            frontendUrl: process.env.FRONTEND_URL || 'https://student-frontend-three.vercel.app',
        });
        return res.status(200).json(result);
    } catch (error) {
        console.error('Forgot password error:', error);
        // Generic response even on failure, to avoid account enumeration.
        return res.status(200).json({ success: true, message: 'If an account with that email exists, a password reset link has been sent.' });
    }
};

const resetPassword = async (req, res) => {
    try {
        const { token, newPassword } = req.body || {};
        const passwordError = validateNewPassword(newPassword);
        if (passwordError) {
            return res.status(400).json({ success: false, error: passwordError });
        }
        const result = await resetPasswordWithToken({
            token,
            newPassword,
            findUserByTokenHash: (hash) => User.findOne({ resetPasswordTokenHash: hash }),
            hashPassword: (password) => bcrypt.hash(password, 10),
        });
        return res.status(result.success ? 200 : 400).json(result);
    } catch (error) {
        console.error('Reset password error:', error);
        return res.status(500).json({ success: false, error: 'Server error. Please try again.' });
    }
};

export { login, verifyUser, changePassword, forgotPassword, resetPassword };
