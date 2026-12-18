import Department from "../models/Department.js"; // Added .js
import Leave from "../models/Leave.js";         // Added .js
import Student from "../models/Student.js"       // Added .js
import { handleError } from "../utils/http.js"

const getSummary = async (req, res) => {
    try {
        const totalStudents = await Student.countDocuments();
        const totalDepartments = await Department.countDocuments();
        const totalSalaries = await Student.aggregate([
            {$group: {_id: null, totalSalary: {$sum : "$salary"}}}
        ])
        const studentAppliedForLeave = await Leave.distinct('studentId')
        const leaveStatus = await Leave.aggregate([
            {$group : {
                _id: "$status",
                count: {$sum: 1}
            }}
        ])

        const leaveSummary = {
            appliedFor: studentAppliedForLeave.length,
            approved: leaveStatus.find(item => item._id === "Approved")?.count || 0,
            rejected: leaveStatus.find(item => item._id === "Rejected")?.count || 0,
            pending: leaveStatus.find(item => item._id === "Pending")?.count || 0,
        }

        return res.status(200).json({
            success: true,
            totalStudents,
            totalDepartments,
            totalSalary: totalSalaries[0]?.totalSalary || 0,
            leaveSummary
        })
    } catch (error) {
        return handleError(res, error, "dashboard summary error")
    }
}
export { getSummary }