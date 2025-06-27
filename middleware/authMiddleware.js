import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const verifyUser = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        console.log("Authorization Header:", authHeader); // << NEW LOG

        if (!authHeader) {
            console.log("Error: Authorization header missing"); // << NEW LOG
            return res.status(401).json({ success: false, error: "Authorization header missing" });
        }

        const token = authHeader.split(' ')[1];
        console.log("Extracted Token:", token); // << NEW LOG

        if (!token) {
            console.log("Error: Token not provided"); // << NEW LOG
            return res.status(401).json({ success: false, error: "Token not provided" });
        }

        // JWT_KEY ကို Vercel environment variables ထဲမှာ သေချာထည့်ထားပါ။
        // process.env.JWT_KEY ကို log ထုတ်တာကတော့ sensitive ဖြစ်တဲ့အတွက် public logs မှာ မထုတ်သင့်ပါ။
        // local မှာ စမ်းသပ်တဲ့အခါ ထုတ်ကြည့်လို့ရပါတယ်။
        // console.log("JWT_KEY:", process.env.JWT_KEY); 

        const decoded = jwt.verify(token, process.env.JWT_KEY);
        console.log("JWT_KEY:", process.env.JWT_KEY);
        console.log("Decoded Token:", decoded); // << NEW LOG

        if (!decoded || !decoded._id) {
            console.log("Error: Invalid token (decoded issue)"); // << NEW LOG
            return res.status(403).json({ success: false, error: "Invalid token" });
        }

        const user = await User.findById(decoded._id).select('-password');
        console.log("Found User:", user ? user._id : "None"); // << NEW LOG

        if (!user) {
            console.log("Error: User not found"); // << NEW LOG
            return res.status(404).json({ success: false, error: "User not found" });
        }

        req.user = user;
        next();
    } catch (error) {
        console.error("Auth Middleware Error:", error); // << NEW LOG (ပိုပြီး အသေးစိတ်)
        // Token Expired Error, Invalid Signature Error တွေကို ပိုပြီးတိတိကျကျ ပြန်ပေးနိုင်ဖို့
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ success: false, error: 'Token expired' });
        }
        if (error.name === 'JsonWebTokenError') {
            return res.status(403).json({ success: false, error: 'Invalid token or signature' });
        }
        return res.status(500).json({ success: false, error: "Server error" });
    }
};

export default verifyUser;