import Leave from "../models/Leave.js"
import Student from '../models/Student.js'

const addLeave = async (req, res) => {
       
    try {
        const { userId, leaveType, startDate, endDate, reason } = req.body
        const student = await Student.findOne({userId})
        if (!student) {
            return res.status(404).json({ success: false, error: "Student not found" });
        } 
        const newLeave = new Leave({
            studentId: student._id, leaveType, startDate, endDate, reason
        })
        await newLeave.save()
        return res.status(200).json({ success: true, message: "Leave save successfully" });
    } catch (error) {
        console.error(error.message);
        return res.status(500).json({ success: false, error: "No Leave save server error" });
    }
}

// backend/controllers/leaveController.js
const getLeave = async (req, res) => {
    try {
        const {id, role} = req.params;
        let leaves
        if (role === "admin") {
            leaves = await Leave.find({studentId: id})
        } else {
            const student = await Student.findOne({userId: id})
            leaves = await Leave.find({studentId: student._id})
            
        }
        return res.status(200).json({ success: true, leaves });

    } catch (error) {
        console.error("Error in getLeave backend:", error.message);
        return res.status(500).json({ success: false, error: "Failed to retrieve leave records due to server error." });
    }
}

const getLeaves = async (req, res) => {
    try {
        const leaves = await Leave.find().populate({
            path: "studentId",
            populate: [
                {
                    path: 'department',
                    select: 'dep_name'
                },
                {
                    path: 'userId',
                    select: 'name'
                }
            ]
        });
        
        return res.status(200).json({ success: true, leaves });
    } catch (error) {
        console.error(error.message);
        return res.status(500).json({ success: false, error: "No Leave get server error" });
    }
}


const getLeaveDetail = async (req, res) => {
    try {
        const { id } = req.params;
        const leave = await Leave.findById({_id: id}).populate({
            path: "studentId",
            populate: [
                {
                    path: 'department',
                    select: 'dep_name'
                },
                {
                    path: 'userId',
                    select: 'name profileImage'
                }
            ]
        });
        
        return res.status(200).json({ success: true, leave });
    } catch (error) {
        console.error(error.message);
        return res.status(500).json({ success: false, error: "No Leave get server error" });
    }
}

const updateLeave = async (req, res) => {
    try {
        const { id } = req.params;
        const leave = await Leave.findByIdAndUpdate({ _id: id }, { status: req.body.status})
        if (!leave) {
            return res.status(404).json({success: false, error: "Leave not founded"})
        }    
        
        return res.status(200).json({ success: true });
    } catch (error) {
        console.error(error.message);
        return res.status(500).json({ success: false, error: "No Leave get server error" });
    }
}

export { addLeave, getLeave, getLeaves, getLeaveDetail, updateLeave }