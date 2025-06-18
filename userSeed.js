// userSeed.js

import User from './models/User.js'
import bcrypt from 'bcrypt'
import connectToDatabase from './db/db.js'
import dotenv from 'dotenv'
// import axios from 'axios';

dotenv.config()

const userRegister = async () => {
  await connectToDatabase()
  try {
    const hashPassword = await bcrypt.hash("admin", 10)
    const newUser = new User({
      name: "Admin",
      email: "admin@gmail.com",
      password: hashPassword,
      role: "admin"
    })
    await newUser.save()
    console.log("✅ Admin user created!")
    process.exit(0)
  } catch (error) {
    console.error("❌ Error creating user:", error)
    process.exit(1)
  }
}

userRegister()
