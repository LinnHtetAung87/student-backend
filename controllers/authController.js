import jwt from 'jsonwebtoken';
import User from '../models/User.js'
import bcrypt from 'bcrypt'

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
            process.env.JWT_Key, 
            {expiresIn: "10d"}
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