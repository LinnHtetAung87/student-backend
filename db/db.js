import mongoose from 'mongoose';

const connectToDatabase = async () => {
    // Reuse an existing/in-flight connection (warm serverless invocations).
    if (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) {
        return mongoose.connection;
    }
    try {
        await mongoose.connect(process.env.MONGODB_URI);
        console.log("✅ MongoDB Connected Successfully!");
        return mongoose.connection;
    } catch (error) {
        console.error("❌ MongoDB connection failed:", error.message);
        // Exiting is right for a long-lived local server, but on Vercel it
        // just kills the invocation; let requests fail with a 500 instead.
        if (!process.env.VERCEL) {
            process.exit(1);
        }
        return null;
    }
};

export default connectToDatabase;
