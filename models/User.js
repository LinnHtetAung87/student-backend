import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    // NOTE: `unique` declares the index, but autoIndex is disabled below:
    // production may already contain duplicate emails (userSeed used to
    // insert a fresh admin on every run), and building a unique index over
    // duplicates would fail at startup. Dedupe first, then create the index
    // manually in Atlas: db.users.createIndex({ email: 1 }, { unique: true })
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    password: { type: String, required: true },
    role: { type: String, enum: ["admin", "student"], required: true },
    profileImage: { type: String },
    resetPasswordTokenHash: { type: String },
    resetPasswordExpires: { type: Date },
    createAt: { type: Date, default: Date.now },
    updateAt: { type: Date, default: Date.now },
}, { autoIndex: false })

const User = mongoose.model("User", userSchema)
export default User
