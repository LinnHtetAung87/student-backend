// userSeed.js — creates the admin account ONCE.
// Previously this inserted a brand-new admin document on every run; with no
// unique index on email, duplicates accumulated and login (findOne) could
// check the password against a different copy than the one that was reset.
import User from './models/User.js';
import bcrypt from 'bcrypt';
import connectToDatabase from './db/db.js';
import dotenv from 'dotenv';
import { emailQuery, normalizeEmail } from './utils/http.js';

dotenv.config();

const userRegister = async () => {
    await connectToDatabase();
    try {
        const email = normalizeEmail(process.env.SEED_ADMIN_EMAIL || 'admin@gmail.com');
        const existing = await User.find(emailQuery(email));
        if (existing.length > 0) {
            console.log(`ℹ️ Admin user ${email} already exists (${existing.length} document(s)); not creating another.`);
            if (existing.length > 1) {
                console.warn('⚠️ Duplicate user documents found for this email — merge/delete the extras in Atlas, then create the unique email index.');
            }
            process.exit(0);
        }
        const password = process.env.SEED_ADMIN_PASSWORD || 'admin';
        if (!process.env.SEED_ADMIN_PASSWORD) {
            console.warn('⚠️ SEED_ADMIN_PASSWORD not set; using the weak default password. Change it immediately after first login.');
        }
        const hashPassword = await bcrypt.hash(password, 10);
        const newUser = new User({
            name: 'Admin',
            email,
            password: hashPassword,
            role: 'admin',
        });
        await newUser.save();
        console.log('✅ Admin user created!');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error creating user:', error);
        process.exit(1);
    }
};

userRegister();
