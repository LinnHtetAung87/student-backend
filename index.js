import 'dotenv/config';
import { createApp } from './app.js';
import connectToDatabase from './db/db.js';

const app = createApp({ ensureDb: connectToDatabase });

// Warm up the MongoDB connection (requests also await/retry it).
connectToDatabase();

// Start Server (Vercel's @vercel/node also accepts the exported app)
app.listen(process.env.PORT || 5000, () => {
    console.log(`🚀 Server is running on port ${process.env.PORT || 5000}`);
});

export default app;
