import mongoose from 'mongoose';

// Cache the in-flight connection promise so concurrent requests share one
// connect attempt, and clear it on failure so the NEXT request retries.
// Previously connectToDatabase ran once at startup: if that first attempt
// failed (transient Atlas/network error), the warm serverless instance
// never reconnected and every query buffered for 10s then 500'd.
let connecting = null;

const connectToDatabase = async () => {
    if (mongoose.connection.readyState === 1) {
        return mongoose.connection;
    }
    if (!connecting) {
        connecting = mongoose.connect(process.env.MONGODB_URI, {
            serverSelectionTimeoutMS: 8000,
            maxPoolSize: 10,
        }).then(() => {
            console.log("✅ MongoDB Connected Successfully!");
            return mongoose.connection;
        }).catch((error) => {
            connecting = null; // allow the next request to retry
            console.error("❌ MongoDB connection failed:", error.message);
            if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
                // Long-lived local server: fail fast. On Vercel, return null
                // so the request gets a clean 503 and a later request retries.
                process.exit(1);
            }
            return null;
        });
    }
    return connecting;
};

export default connectToDatabase;
