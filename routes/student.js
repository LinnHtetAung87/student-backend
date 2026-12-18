import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import requireAdmin from '../middleware/requireAdmin.js';
import { addStudent, upload, getStudents, getStudent, updateStudent, fetchStudentsByDepId, exportStudentsCsv } from '../controllers/studentController.js';

export const createStudentRouter = () => {
    const router = express.Router();
    router.post('/add', authMiddleware, requireAdmin, upload.single('image'), addStudent);
    router.get('/', authMiddleware, requireAdmin, getStudents);
    router.get('/export/csv', authMiddleware, requireAdmin, exportStudentsCsv);
    router.get('/department/:id', authMiddleware, requireAdmin, fetchStudentsByDepId);
    router.get('/:id', authMiddleware, getStudent);
    router.put('/:id', authMiddleware, requireAdmin, updateStudent);
    return router;
};

export default createStudentRouter();
