import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const verifyUser = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || typeof authHeader !== 'string') {
            return res.status(401).json({ success: false, error: 'Authorization header missing' });
        }

        const [scheme, token, ...rest] = authHeader.split(' ');
        if (scheme !== 'Bearer' || !token || rest.length > 0) {
            return res.status(401).json({ success: false, error: 'Token not provided' });
        }

        if (!process.env.JWT_KEY) {
            console.error('JWT_KEY is not configured');
            return res.status(500).json({ success: false, error: 'Server error' });
        }

        const decoded = jwt.verify(token, process.env.JWT_KEY, { algorithms: ['HS256'] });
        if (!decoded || !decoded._id) {
            return res.status(401).json({ success: false, error: 'Invalid token' });
        }

        const user = await User.findById(decoded._id)
            .select('-password -resetPasswordTokenHash -resetPasswordExpires');
        if (!user) {
            return res.status(401).json({ success: false, error: 'User not found' });
        }

        req.user = user;
        return next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ success: false, error: 'Token expired' });
        }
        if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
            return res.status(401).json({ success: false, error: 'Invalid token or signature' });
        }
        console.error('Auth middleware error:', error.message);
        return res.status(500).json({ success: false, error: 'Server error' });
    }
};

export default verifyUser;
