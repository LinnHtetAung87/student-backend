import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import requireAdmin from '../middleware/requireAdmin.js';
import { getSummary } from '../controllers/dashboardController.js';

export const createDashboardRouter = () => {
    const router = express.Router();
    router.get('/summary', authMiddleware, requireAdmin, getSummary);
    return router;
};

export default createDashboardRouter();
