import multer from "multer";
import Student from "../models/Student.js";
import User from "../models/User.js";
import bcrypt from 'bcrypt';
import Department from "../models/Department.js";
import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import {
    isValidObjectId, handleError, emailQuery, normalizeEmail,
    isValidEmail, validateNewPassword, escapeRegExp, parsePagination,
} from "../utils/http.js";

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

const storage = new CloudinaryStorage({
    cloudinary: cloudinary,
    params: {
        folder: 'student_profiles',
        public_id: (req, file) => Date.now() + '-' + file.originalname.split('.')[0],
    },
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.mimetype && file.mimetype.startsWith('image/')) return cb(null, true);
        const error = new Error('Only image uploads are allowed');
        error.code = 'INVALID_FILE_TYPE';
        return cb(error);
    },
});

const addStudent = async (req, res) => {
    let savedUser = null;
    try {
        const {
            name, email, studentId, dob, gender, maritalStatus,
            designation, department, salary, password,
        } = req.body || {};

        // Validate everything before creating anything, so a bad request
        // cannot leave an orphan login account behind.
        if (!name?.trim() || !normalizeEmail(email) || !studentId?.trim() || !department || !password) {
            return res.status(400).json({ success: false, error: "Name, email, studentId, department and password are required" });
        }
        if (!isValidEmail(email)) {
            return res.status(400).json({ success: false, error: "Invalid email address" });
        }
        const passwordError = validateNewPassword(password);
        if (passwordError) {
            return res.status(400).json({ success: false, error: passwordError });
        }
        if (!isValidObjectId(department)) {
            return res.status(400).json({ success: false, error: "Invalid department id" });
        }
        const salaryValue = salary === undefined || salary === '' ? 0 : Number(salary);
        if (!Number.isFinite(salaryValue) || salaryValue < 0) {
            return res.status(400).json({ success: false, error: "Salary must be a non-negative number" });
        }
        if (dob && Number.isNaN(new Date(dob).getTime())) {
            return res.status(400).json({ success: false, error: "Invalid date of birth" });
        }

        const [existingUser, existingStudent, departmentDoc] = await Promise.all([
            User.findOne(emailQuery(email)),
            Student.findOne({ studentId: studentId.trim() }),
            Department.findById(department),
        ]);
        if (existingUser) {
            return res.status(400).json({ success: false, error: "user already registered in student" });
        }
        if (existingStudent) {
            return res.status(400).json({ success: false, error: "Student ID already exists" });
        }
        if (!departmentDoc) {
            return res.status(400).json({ success: false, error: "Department not found" });
        }

        const hashPassword = await bcrypt.hash(password, 10);
        const newUser = new User({
            name: name.trim(),
            email: normalizeEmail(email),
            password: hashPassword,
            // Role is never taken from the request body: this endpoint
            // creates students only (prevents privilege escalation).
            role: 'student',
            profileImage: req.file ? (req.file.path || req.file.filename) : ""
        });
        savedUser = await newUser.save();

        const newStudent = new Student({
            userId: savedUser._id,
            studentId: studentId.trim(),
            dob: dob || undefined,
            gender, maritalStatus, designation,
            department,
            salary: salaryValue
        });
        await newStudent.save();
        return res.status(200).json({ success: true, message: "Student Created", student: newStudent });
    } catch (error) {
        // Roll back the login account if the student record failed.
        if (savedUser) {
            try { await User.deleteMany({ _id: savedUser._id }); } catch { /* best effort */ }
        }
        return handleError(res, error, "add student server error");
    }
};

const buildStudentFilter = async (query = {}) => {
    const filter = {};
    if (query.department) {
        if (!isValidObjectId(query.department)) return { error: "Invalid department id" };
        filter.department = query.department;
    }
    const search = typeof query.search === 'string' ? query.search.trim() : '';
    if (search) {
        const regex = { $regex: escapeRegExp(search), $options: 'i' };
        const matchingUsers = await User.find({ $or: [{ name: regex }, { email: regex }] }).select('_id');
        filter.$or = [
            { studentId: regex },
            { designation: regex },
            { userId: { $in: matchingUsers.map(u => u._id) } },
        ];
    }
    return { filter };
};

const getStudents = async (req, res) => {
    try {
        const { filter, error } = await buildStudentFilter(req.query);
        if (error) return res.status(400).json({ success: false, error });
        const pagination = parsePagination(req.query);
        const total = await Student.countDocuments(filter);

        let query = Student.find(filter)
            .populate('userId', { password: 0, resetPasswordTokenHash: 0, resetPasswordExpires: 0 })
            .populate("department");
        if (pagination) {
            query = query.sort({ createdAt: -1 }).skip(pagination.skip).limit(pagination.limit);
        }
        const students = await query;
        return res.status(200).json({
            success: true,
            students,
            total,
            page: pagination?.page ?? 1,
            limit: pagination?.limit ?? total,
            totalPages: pagination ? Math.max(1, Math.ceil(total / pagination.limit)) : 1,
        });
    } catch (error) {
        return handleError(res, error, "get students server error");
    }
};

const getStudent = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, error: "Invalid student id" });
        }
        let student = await Student.findById(id)
            .populate('userId', { password: 0, resetPasswordTokenHash: 0, resetPasswordExpires: 0 })
            .populate("department");
        if (!student) {
            student = await Student.findOne({ userId: id })
                .populate('userId', { password: 0, resetPasswordTokenHash: 0, resetPasswordExpires: 0 })
                .populate("department");
        }
        if (!student) {
            return res.status(404).json({ success: false, error: "Student not found" });
        }
        const ownerId = student.userId?._id ?? student.userId;
        if (req.user.role !== 'admin' && String(ownerId) !== String(req.user._id)) {
            return res.status(403).json({ success: false, error: "You can only view your own profile" });
        }
        return res.status(200).json({ success: true, student });
    } catch (error) {
        return handleError(res, error, "get students server error");
    }
};

const updateStudent = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, error: "Invalid student id" });
        }
        const { name, maritalStatus, designation, salary, department } = req.body || {};

        const student = await Student.findById(id);
        if (!student) {
            return res.status(404).json({ success: false, error: "Student not found" });
        }

        const studentUpdate = { updatedAt: new Date() };
        if (maritalStatus !== undefined) studentUpdate.maritalStatus = maritalStatus;
        if (designation !== undefined) studentUpdate.designation = designation;
        if (salary !== undefined && salary !== '') {
            const salaryValue = Number(salary);
            if (!Number.isFinite(salaryValue) || salaryValue < 0) {
                return res.status(400).json({ success: false, error: "Salary must be a non-negative number" });
            }
            studentUpdate.salary = salaryValue;
        }
        if (department !== undefined && department !== '') {
            if (!isValidObjectId(department)) {
                return res.status(400).json({ success: false, error: "Invalid department id" });
            }
            const departmentDoc = await Department.findById(department);
            if (!departmentDoc) {
                return res.status(400).json({ success: false, error: "Department not found" });
            }
            studentUpdate.department = department;
        }
        if (name !== undefined && !String(name).trim()) {
            return res.status(400).json({ success: false, error: "Name cannot be empty" });
        }

        if (name !== undefined) {
            const updateUser = await User.findByIdAndUpdate(
                { _id: student.userId },
                { name: String(name).trim() },
                { new: true, runValidators: true }
            );
            if (!updateUser) {
                return res.status(404).json({ success: false, error: "User not found" });
            }
        }
        const updatedStudent = await Student.findByIdAndUpdate(
            { _id: id }, studentUpdate, { new: true, runValidators: true }
        );
        return res.status(200).json({ success: true, message: "Student updated successfully", student: updatedStudent });
    } catch (error) {
        return handleError(res, error, "Update student server error");
    }
};

const fetchStudentsByDepId = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, error: "Invalid department id" });
        }
        const students = await Student.find({ department: id })
            .populate('userId', { password: 0, resetPasswordTokenHash: 0, resetPasswordExpires: 0 });
        return res.status(200).json({ success: true, students });
    } catch (error) {
        return handleError(res, error, "get students by dep ID server error");
    }
};

const csvCell = (value) => {
    let text = value === null || value === undefined ? '' : String(value);
    // Neutralise spreadsheet formula injection.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
};

const exportStudentsCsv = async (req, res) => {
    try {
        const { filter, error } = await buildStudentFilter(req.query);
        if (error) return res.status(400).json({ success: false, error });
        const students = await Student.find(filter)
            .populate('userId', 'name email')
            .populate('department', 'dep_name');
        const header = ['studentId', 'name', 'email', 'department', 'designation', 'gender', 'maritalStatus', 'dob', 'salary'];
        const lines = [header.join(',')];
        for (const s of students) {
            lines.push([
                s.studentId,
                s.userId?.name,
                s.userId?.email,
                s.department?.dep_name,
                s.designation,
                s.gender,
                s.maritalStatus,
                s.dob ? new Date(s.dob).toISOString().slice(0, 10) : '',
                s.salary,
            ].map(csvCell).join(','));
        }
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="students.csv"');
        return res.status(200).send(lines.join('\n') + '\n');
    } catch (error) {
        return handleError(res, error, "export students server error");
    }
};

export { addStudent, upload, getStudents, getStudent, updateStudent, fetchStudentsByDepId, exportStudentsCsv };
