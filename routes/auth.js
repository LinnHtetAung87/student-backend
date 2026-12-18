import express from 'express'
import { login, verifyUser, forgotPassword, resetPassword } from '../controllers/authController.js'
import authMiddleware from '../middleware/authMiddleware.js'
import { rateLimit } from '../middleware/rateLimit.js'

const router = express.Router()
router.post('/login', login)
router.get('/verify', authMiddleware, verifyUser)
router.post('/forgot-password', rateLimit({ max: 5 }), forgotPassword)
router.post('/reset-password', rateLimit({ max: 10 }), resetPassword)
export default router;
