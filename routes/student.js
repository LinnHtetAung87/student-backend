import express from 'express'
import authMiddleware from '../middleware/authMiddleware.js'
import { addStudent, upload, getStudents, getStudent, updateStudent, fetchStudentsByDepId } from '../controllers/studentController.js'

const router = express.Router()
router.post('/add', authMiddleware, upload.single('image'), addStudent)
router.get('/', authMiddleware, getStudents)
router.get('/:id', authMiddleware, getStudent)
router.put('/:id', authMiddleware, updateStudent)
router.get('/department/:id', authMiddleware, fetchStudentsByDepId)

export default router