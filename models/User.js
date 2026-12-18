import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
    name: {type: String, required: true},
    email: {type: String, required: true},
    password: {type: String, required: true},
    role: {type: String, enum: ["admin", "student"], required: true},
    profileImage: {type: String},
    resetPasswordTokenHash: {type: String},
    resetPasswordExpires: {type: Date},
    createAt: {type: Date, default: Date.now},
    updateAt: {type: Date, default: Date.now},

})

const User = mongoose.model("User", userSchema)
export default User