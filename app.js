import express from 'express';
import cors from 'cors';
import { createAuthRouter } from './routes/auth.js';
import { createDepartmentRouter } from './routes/department.js';
import { createStudentRouter } from './routes/student.js';
import { createSalaryRouter } from './routes/salary.js';
import { createSettingRouter } from './routes/setting.js';
import { createLeaveRouter } from './routes/leave.js';
import { createDashboardRouter } from './routes/dashboard.js';

const allowedOrigins = () => {
    if (process.env.CORS_ORIGINS) {
        return process.env.CORS_ORIGINS.split(',').map(o => o.trim()).filter(Boolean);
    }
    const origins = ['https://student-frontend-three.vercel.app'];
    if (process.env.NODE_ENV !== 'production') {
        origins.push('http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173');
    }
    return origins;
};

/**
 * Builds the Express app without connecting to MongoDB or listening,
 * so tests can mount it against a mocked model layer.
 */
export const createApp = ({ ensureDb } = {}) => {
    const app = express();
    app.disable('x-powered-by');
    // Behind Vercel's proxy: makes req.ip the real client IP (rate limits).
    app.set('trust proxy', 1);

    const origins = allowedOrigins();
    app.use(cors({
        origin: (origin, callback) => {
            // Allow non-browser clients (no Origin) and allowlisted origins.
            // Disallowed origins simply get no CORS headers.
            callback(null, !origin || origins.includes(origin));
        },
        credentials: true,
    }));

    app.use((req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
        next();
    });

    app.use(express.json({ limit: '100kb' }));
    app.use(express.urlencoded({ extended: false, limit: '100kb' }));
    app.use(express.static('public/uploads'));

    app.get('/', (req, res) => {
        res.status(200).send('🎉 Student Backend API is running!');
    });
    app.get('/api/health', (req, res) => {
        res.status(200).json({ success: true, status: 'ok' });
    });

    if (ensureDb) {
        // Await (and if needed retry) the MongoDB connection before any
        // API route touches a model, instead of letting queries buffer
        // for 10s and fail on a warm instance whose first connect failed.
        app.use('/api', async (req, res, next) => {
            if (req.path === '/health') return next();
            const connection = await ensureDb();
            if (!connection) {
                return res.status(503).json({ success: false, error: 'Database unavailable, please retry' });
            }
            return next();
        });
    }

    app.use('/api/auth', createAuthRouter());
    app.use('/api/department', createDepartmentRouter());
    // Alias: one frontend component calls the plural path.
    app.use('/api/departments', createDepartmentRouter());
    app.use('/api/student', createStudentRouter());
    app.use('/api/salary', createSalaryRouter());
    app.use('/api/leave', createLeaveRouter());
    app.use('/api/setting', createSettingRouter());
    app.use('/api/dashboard', createDashboardRouter());

    app.use((req, res) => {
        res.status(404).json({ success: false, error: 'Route not found' });
    });

    // JSON error handler: malformed bodies, oversized payloads and upload
    // errors must not fall through to Express's HTML error page.
    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        if (error?.type === 'entity.parse.failed' || error instanceof SyntaxError) {
            return res.status(400).json({ success: false, error: 'Invalid JSON body' });
        }
        if (error?.type === 'entity.too.large') {
            return res.status(413).json({ success: false, error: 'Request body too large' });
        }
        if (error?.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ success: false, error: 'Image must be 5MB or smaller' });
        }
        if (error?.code === 'INVALID_FILE_TYPE' || error?.name === 'MulterError') {
            return res.status(400).json({ success: false, error: error.message || 'Invalid upload' });
        }
        console.error('Unhandled error:', error);
        return res.status(500).json({ success: false, error: 'Server error' });
    });

    return app;
};

export default createApp;
