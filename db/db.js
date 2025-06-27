import mongoose from 'mongoose'
//import dotenv from 'dotenv'

//dotenv.config() // ← အရေးကြီးပါတယ်

const connectToDatabase = async () => {
    try {
        await mongoose.connect(process.env.MONGODB_URI, {
            useNewUrlParser: true,
            //useUnifiedTopology: true,
        })
        console.log("✅ MongoDB Connected Successfully!")
    } catch (error) {
        console.error("❌ MongoDB connection failed:", error)
        process.exit(1) // stop the app if DB can't connect
    }
}

export default connectToDatabase
