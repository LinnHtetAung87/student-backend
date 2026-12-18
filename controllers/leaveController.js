import Leave from "../models/Leave.js";
import Student from '../models/Student.js';
import { isValidObjectId, handleError } from "../utils/http.js";

const LEAVE_TYPES = ["Sick Leave", "Casual Leave", "Maternity Leave", "Annual Leave"];
const LEAVE_STATUSES = ["Pending", "Approved", "Rejected"];

const addLeave = async (req, res) => {
    try {
        const { userId, leaveType, startDate, endDate, reason } = req.body || {};

        // Students can only apply for themselves; admins may apply for anyone.
        let targetUserId = userId;
        if (req.user.role !== 'admin') {
            if (userId && String(userId) !== String(req.user._id)) {
                return res.status(403).json({ success: false, error: "You can only apply for leave for yourself" });
            }
            targetUserId = req.user._id;
        }
        if (!targetUserId || !isValidObjectId(String(targetUserId))) {
            return res.status(400).json({ success: false, error: "Valid userId is required" });
        }
        if (!LEAVE_TYPES.includes(leaveType)) {
            return res.status(400).json({ success: false, error: `Leave type must be one of: ${LEAVE_TYPES.join(', ')}` });
        }
        const start = new Date(startDate);
        const end = new Date(endDate);
        if (!startDate || !endDate || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
            return res.status(400).json({ success: false, error: "Valid start and end dates are required" });
        }
        if (end < start) {
            return res.status(400).json({ success: false, error: "End date cannot be before start date" });
        }
        if (!reason?.trim()) {
            return res.status(400).json({ success: false, error: "Reason is required" });
        }

        const student = await Student.findOne({ userId: targetUserId });
        if (!student) {
            return res.status(404).json({ success: false, error: "Student not found" });
        }
        const newLeave = new Leave({
            studentId: student._id,
            leaveType,
            startDate: start,
            endDate: end,
            reason: reason.trim(),
            // status always starts Pending; never taken from the body.
        });
        await newLeave.save();
        return res.status(200).json({ success: true, message: "Leave save successfully", leave: newLeave });
    } catch (error) {
        return handleError(res, error, "No Leave save server error");
    }
};

/**
 * Route shape is /:id/:role for frontend compatibility, but the role is
 * derived from the JWT — the URL role is ignored (previously a student
 * could pass role=admin with any id and read other students' records).
 * Admin: id is the Student _id. Student: id must be their own user _id.
 */
const resolveStudentForRead = async (req, res) => {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
        res.status(400).json({ success: false, error: "Invalid id" });
        return null;
    }
    if (req.user.role === 'admin') {
        const byStudentId = await Student.findById(id);
        if (byStudentId) return byStudentId;
        const byUserId = await Student.findOne({ userId: id });
        if (byUserId) return byUserId;
        res.status(404).json({ success: false, error: "Student not found" });
        return null;
    }
    if (String(id) !== String(req.user._id)) {
        res.status(403).json({ success: false, error: "You can only view your own records" });
        return null;
    }
    const student = await Student.findOne({ userId: req.user._id });
    if (!student) {
        res.status(404).json({ success: false, error: "Student not found" });
        return null;
    }
    return student;
};

const getLeave = async (req, res) => {
    try {
        const student = await resolveStudentForRead(req, res);
        if (!student) return undefined;
        const leaves = await Leave.find({ studentId: student._id });
        return res.status(200).json({ success: true, leaves });
    } catch (error) {
        return handleError(res, error, "Failed to retrieve leave records due to server error.");
    }
};

const populateLeaveStudent = (query) => query.populate({
    path: "studentId",
    populate: [
        { path: 'department', select: 'dep_name' },
        { path: 'userId', select: 'name profileImage' },
    ],
});

const getLeaves = async (req, res) => {
    try {
        const leaves = await populateLeaveStudent(Leave.find());
        return res.status(200).json({ success: true, leaves });
    } catch (error) {
        return handleError(res, error, "No Leave get server error");
    }
};

const getLeaveDetail = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, error: "Invalid leave id" });
        }
        const leave = await populateLeaveStudent(Leave.findById(id));
        if (!leave) {
            return res.status(404).json({ success: false, error: "Leave not found" });
        }
        if (req.user.role !== 'admin') {
            const ownerId = leave.studentId?.userId?._id ?? leave.studentId?.userId;
            if (String(ownerId) !== String(req.user._id)) {
                return res.status(403).json({ success: false, error: "You can only view your own leave records" });
            }
        }
        return res.status(200).json({ success: true, leave });
    } catch (error) {
        return handleError(res, error, "No Leave get server error");
    }
};

const updateLeave = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, error: "Invalid leave id" });
        }
        const { status } = req.body || {};
        if (!LEAVE_STATUSES.includes(status)) {
            return res.status(400).json({ success: false, error: `Status must be one of: ${LEAVE_STATUSES.join(', ')}` });
        }
        const leave = await Leave.findByIdAndUpdate(
            { _id: id },
            { status, updatedAt: new Date() },
            { new: true, runValidators: true }
        );
        if (!leave) {
            return res.status(404).json({ success: false, error: "Leave not founded" });
        }
        return res.status(200).json({ success: true, leave });
    } catch (error) {
        return handleError(res, error, "No Leave get server error");
    }
};

export { addLeave, getLeave, getLeaves, getLeaveDetail, updateLeave, resolveStudentForRead };
