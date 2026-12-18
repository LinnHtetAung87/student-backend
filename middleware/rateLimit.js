// Simple in-memory rate limiter (per IP). Good enough for a small app;
// resets on cold start, which is acceptable for abuse deterrence here.
export const rateLimit = ({ windowMs = 15 * 60 * 1000, max = 5 } = {}) => {
    const hits = new Map();
    return (req, res, next) => {
        // req.ip respects Express 'trust proxy' (set in app.js for Vercel).
        const key = req.ip || 'unknown';
        const now = Date.now();
        // Occasional sweep so the map cannot grow without bound.
        if (hits.size > 10000) {
            for (const [k, v] of hits) {
                if (now > v.resetAt) hits.delete(k);
            }
        }
        let entry = hits.get(key);
        if (!entry || now > entry.resetAt) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(key, entry);
        }
        entry.count += 1;
        res.setHeader('X-RateLimit-Limit', String(max));
        res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));
        if (entry.count > max) {
            res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
            return res.status(429).json({ success: false, error: 'Too many requests. Please try again later.' });
        }
        return next();
    };
};
