import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import requireAdmin from '../middleware/requireAdmin.js';
import { addDepartment, getDepartments, getDepartment, updateDepartment, deleteDepartment } from '../controllers/departmentController.js';

export const createDepartmentRouter = () => {
    const router = express.Router();
    router.post('/add', authMiddleware, requireAdmin, addDepartment);
    router.get('/', authMiddleware, getDepartments);
    router.get('/:id', authMiddleware, getDepartment);
    router.put('/:id', authMiddleware, requireAdmin, updateDepartment);
    router.delete('/:id', authMiddleware, requireAdmin, deleteDepartment);
    return router;
};

export default createDepartmentRouter();
