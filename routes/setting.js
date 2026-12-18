import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { changePassword } from '../controllers/settingController.js';

export const createSettingRouter = () => {
    const router = express.Router();
    router.put('/change-password', authMiddleware, rateLimit({ max: 10 }), changePassword);
    return router;
};

export default createSettingRouter();
