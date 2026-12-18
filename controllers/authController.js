import jwt from 'jsonwebtoken';
import User from '../models/User.js'
import bcrypt from 'bcrypt'
import { requestPasswordReset, resetPasswordWithToken } from '../utils/passwordReset.js';
import { sendPasswordResetEmail } from '../utils/mailer.js';

const login = async (req, res) => {
    try {
        const {email,password} = req.body;
        const user = await User.findOne({email})
        if (!user){
            res.status(404).json({success: false, error: "User Not Found"})
        }
        const isMatch = await bcrypt.compare(password, user.password)
        if (!isMatch) {
            res.status(404).json({success: false, error: "Wrong Password"})
        }

        const token = jwt.sign(
            { _id: user._id, role: user.role },
            process.env.JWT_KEY, 
            {expiresIn: "7d"}
        );
        res
        .status(200)
        .json({
            success: true, 
            token, 
            user: { _id: user._id, name: user.name, role: user.role },
        });

    } catch (error) {
        res.status(500).json({success: false, error: error.message})
    }

};

const verifyUser = async (req, res) => {
    try {
        // authMiddleware ကနေ ဖြတ်သန်းလာတယ်ဆိုရင် token မှန်ကန်ပြီး user information ကို req.user မှာ တွဲပါလာပါမယ်
        return res.status(200).json({ success: true, user: req.user });
    } catch (error) {
        console.error("Verification error:", error);
        return res.status(500).json({ success: false, error: "Server error during verification" });
    }
}

export { login, verifyUser };
const forgotPassword = async (req, res) => {
    try {
        const result = await requestPasswordReset({
            email: req.body?.email,
            findUser: (email) => User.findOne({ email }),
            sendResetEmail: sendPasswordResetEmail,
            frontendUrl: process.env.FRONTEND_URL || 'https://student-frontend-three.vercel.app',
        });
        return res.status(200).json(result);
    } catch (error) {
        console.error('Forgot password error:', error);
        // Generic response even on failure, to avoid account enumeration.
        return res.status(200).json({ success: true, message: 'If an account with that email exists, a password reset link has been sent.' });
    }
};

const resetPassword = async (req, res) => {
    try {
        const { token, newPassword } = req.body || {};
        const result = await resetPasswordWithToken({
            token,
            newPassword,
            findUserByTokenHash: (hash) => User.findOne({ resetPasswordTokenHash: hash }),
            hashPassword: (password) => bcrypt.hash(password, 10),
        });
        return res.status(result.success ? 200 : 400).json(result);
    } catch (error) {
        console.error('Reset password error:', error);
        return res.status(500).json({ success: false, error: 'Server error. Please try again.' });
    }
};

export { forgotPassword, resetPassword };
