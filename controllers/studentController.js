import multer from "multer";
import Student from "../models/Student.js";
import User from "../models/User.js";
import bcrypt from 'bcrypt'
import Department from "../models/Department.js";
import path from 'path';
import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryStorage } from 'multer-storage-cloudinary';

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

const storage = new CloudinaryStorage({
    cloudinary: cloudinary,
    params: {
        folder: 'student_profiles', // Optional: Folder in Cloudinary to store your images
        public_id: (req, file) => Date.now() + '-' + file.originalname.split('.')[0], // Optional: Custom public ID
    },
});

// Local Disk Storage
const localStorage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'public/uploads');
    },
    filename: function (req, file, cb) {
        cb(null, Date.now() + '-' + file.originalname);
    }
});

const upload = multer({ storage: storage })

const addStudent = async (req, res) => {
    try {
        const { name, email, studentId, dob, gender, maritalStatus, designation, department, salary, password, role } = req.body;
        const user = await User.findOne({email})
        if (user) {
            return res.status(400).json({success: false, error: "user already registered in student"});
        }
        const hashPassword = await bcrypt.hash(password, 10)

        const newUser = new User({
            name, email, password: hashPassword, role, profileImage: req.file ? (req.file.path || req.file.filename) : ""
 
        })
        const savedUser = await newUser.save()

        const newStudent = new Student({
            userId: savedUser._id,
            studentId,
            dob,
            gender,
            maritalStatus,
            designation,
            department,
            salary
        })
        await newStudent.save()
        return res.status(200).json({success: true, message: "Student Created"})
    } catch (error) {
        return res.status(500).json({success: false, error: "add student server error"})
    }
}

const getStudents = async (req, res) => {
    
    try {
        const students = await Student.find().populate('userId', { password: 0 }).populate("department");
        return res.status(200).json({ success: true, students });
    } catch (error) {
        return res.status(500).json({ success: false, error: "get students server error" });
    }
}

const getStudent = async (req, res) => {
    const {id} = req.params;
    try {
        let student;
        student = await Student.findById({_id: id}).populate('userId', { password: 0 }).populate("department");
        if (!student) {
           student = await Student.findOne({ userId: id }).populate('userId', { password: 0 }).populate("department");
        }
        return res.status(200).json({ success: true, student });
    } catch (error) {
        return res.status(500).json({ success: false, error: "get students server error" });
    }
}

const updateStudent = async (req, res) => {
    const { id } = req.params;
    const { name, maritalStatus, designation, salary, department } = req.body;

    try {
        const student = await Student.findById({_id: id})

        if (!student) {
            return res.status(404).json({ success: false, error: "Student not found" });
        }

        const user = await User.findById({_id: student.userId})
        if (!user) {
            return res.status(404).json({ success: false, error: "User not found" });
        }
        const updateUser = await User.findByIdAndUpdate({_id: student.userId}, {name})
        const updateStudent = await Student.findByIdAndUpdate({_id: id}, {
            maritalStatus, designation, salary, department
        })

        if (!updateStudent || !updateUser) {
            return res.status(404).json({ success: false, error: "document not found" });
        }

        return res.status(200).json({ success: true, message: "Student updated successfully" });

    } catch (error) {
        console.error(error);
        return res.status(500).json({ success: false, error: "Update student server error" });
    }
};

const fetchStudentsByDepId = async (req, res) => {
    const {id} = req.params;
    try {
        const students = await Student.find({department: id})
        return res.status(200).json({ success: true, students });
    } catch (error) {
        return res.status(500).json({ success: false, error: "get students by dep ID server error" });
    }
};

export { addStudent, upload, getStudents, getStudent, updateStudent, fetchStudentsByDepId }