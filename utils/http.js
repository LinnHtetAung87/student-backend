import mongoose from 'mongoose';

export const isValidObjectId = (id) =>
    typeof id === 'string' && mongoose.Types.ObjectId.isValid(id) && String(new mongoose.Types.ObjectId(id)) === id.toLowerCase();

export const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const normalizeEmail = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

/**
 * Case-insensitive exact-match query for an email address.
 * Legacy user documents may store mixed-case emails (the schema only
 * lowercases on new saves), so an exact { email } lookup can miss them.
 */
export const emailQuery = (email) => ({
    email: { $regex: `^${escapeRegExp(normalizeEmail(email))}$`, $options: 'i' },
});

export const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));

/** bcrypt silently truncates inputs past 72 bytes; reject longer new passwords. */
export const validateNewPassword = (password) => {
    if (typeof password !== 'string' || password.length < 6) {
        return 'Password must be at least 6 characters.';
    }
    if (Buffer.byteLength(password, 'utf8') > 72) {
        return 'Password must be at most 72 bytes.';
    }
    return null;
};

/**
 * Maps known Mongoose errors to 4xx responses and everything else to a
 * generic 500. Never leaks stack traces or raw driver messages.
 */
export const handleError = (res, error, fallbackMessage = 'Server error') => {
    if (error?.name === 'ValidationError') {
        const first = Object.values(error.errors || {})[0];
        return res.status(400).json({ success: false, error: first?.message || 'Validation failed' });
    }
    if (error?.name === 'CastError') {
        return res.status(400).json({ success: false, error: `Invalid ${error.path || 'id'}` });
    }
    if (error?.code === 11000) {
        const field = Object.keys(error.keyPattern || error.keyValue || {})[0] || 'field';
        return res.status(409).json({ success: false, error: `A record with this ${field} already exists` });
    }
    console.error(fallbackMessage, error);
    return res.status(500).json({ success: false, error: fallbackMessage });
};

export const parsePagination = (query = {}) => {
    const hasPage = query.page !== undefined;
    const hasLimit = query.limit !== undefined;
    if (!hasPage && !hasLimit) return null;
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
    return { page, limit, skip: (page - 1) * limit };
};
