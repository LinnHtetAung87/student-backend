import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import requireAdmin from '../middleware/requireAdmin.js';
import { addLeave, getLeave, getLeaves, getLeaveDetail, updateLeave } from '../controllers/leaveController.js';

export const createLeaveRouter = () => {
    const router = express.Router();
    router.post('/add', authMiddleware, addLeave);
    router.get('/detail/:id', authMiddleware, getLeaveDetail);
    router.get('/:id/:role', authMiddleware, getLeave);
    router.get('/', authMiddleware, requireAdmin, getLeaves);
    router.put('/:id', authMiddleware, requireAdmin, updateLeave);
    return router;
};

export default createLeaveRouter();
