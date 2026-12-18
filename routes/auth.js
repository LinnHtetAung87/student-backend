import express from 'express';
import { login, verifyUser, changePassword, forgotPassword, resetPassword } from '../controllers/authController.js';
import authMiddleware from '../middleware/authMiddleware.js';
import { rateLimit } from '../middleware/rateLimit.js';

export const createAuthRouter = () => {
    const router = express.Router();
    router.post('/login', rateLimit({ max: 30 }), login);
    router.get('/verify', authMiddleware, verifyUser);
    router.post('/change-password', authMiddleware, rateLimit({ max: 10 }), changePassword);
    router.put('/change-password', authMiddleware, rateLimit({ max: 10 }), changePassword);
    router.post('/forgot-password', rateLimit({ max: 5 }), forgotPassword);
    router.post('/reset-password', rateLimit({ max: 10 }), resetPassword);
    return router;
};

export default createAuthRouter();
