import express from 'express'
import cors from 'cors'
//import dotenv from 'dotenv'
import connectToDatabase from './db/db.js'
import authRouter from './routes/auth.js'
import departmentRouter from './routes/department.js'
import studentRouter from './routes/student.js'
import salaryRouter from './routes/salary.js'
import settingRouter from './routes/setting.js'
import leaveRouter from './routes/leave.js'
import dashboardRouter from './routes/dashboard.js'
import 'dotenv/config';

//dotenv.config()

const app = express()
app.use(cors({
    origin: ["https://student-frontend-three.vercel.app", "https://student-frontend-three.vercel.app/", "http://localhost:5000"],
    credentials: true
}))
app.use(express.json())
app.use(express.static('public/uploads'))
app.use('/api/auth', authRouter)
app.use('/api/department', departmentRouter)
app.use('/api/student', studentRouter)
app.use('/api/salary', salaryRouter)
app.use('/api/leave', leaveRouter)
app.use('/api/setting', settingRouter)
app.use('/api/dashboard', dashboardRouter)

app.get('/', (req, res) => {
    res.status(200).send('🎉 Student Backend API is running!');
  });
  

// Connect to MongoDB
connectToDatabase()

// Start Server
app.listen(process.env.PORT || 5000, () => {
    console.log(`🚀 Server is running on port ${process.env.PORT || 5000}`)
})
