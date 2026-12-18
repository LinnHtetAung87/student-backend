import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import requireAdmin from '../middleware/requireAdmin.js';
import { addSalary, getSalary } from '../controllers/salaryController.js';

export const createSalaryRouter = () => {
    const router = express.Router();
    router.post('/add', authMiddleware, requireAdmin, addSalary);
    router.get('/:id/:role', authMiddleware, getSalary);
    return router;
};

export default createSalaryRouter();
