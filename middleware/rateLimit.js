// Simple in-memory rate limiter (per IP). Good enough for a small app;
// resets on cold start, which is acceptable for abuse deterrence here.
export const rateLimit = ({ windowMs = 15 * 60 * 1000, max = 5 } = {}) => {
    const hits = new Map();
    return (req, res, next) => {
        const key = req.ip || req.headers['x-forwarded-for'] || 'unknown';
        const now = Date.now();
        const entry = hits.get(key) || { count: 0, resetAt: now + windowMs };
        if (now > entry.resetAt) {
            entry.count = 0;
            entry.resetAt = now + windowMs;
        }
        entry.count += 1;
        hits.set(key, entry);
        if (entry.count > max) {
            return res.status(429).json({ success: false, error: 'Too many requests. Please try again later.' });
        }
        next();
    };
};
