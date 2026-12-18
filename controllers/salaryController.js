import Salary from "../models/Salary.js";
import Student from "../models/Student.js";
import { isValidObjectId, handleError } from "../utils/http.js";
import { resolveStudentForRead } from "./leaveController.js";

const toAmount = (value, { required = false } = {}) => {
    if (value === undefined || value === null || value === '') {
        return required ? NaN : 0;
    }
    return Number(value);
};

const addSalary = async (req, res) => {
    try {
        const { studentId, basicSalary, allowances, deductions, payDate } = req.body || {};
        if (!studentId || !isValidObjectId(String(studentId))) {
            return res.status(400).json({ success: false, error: "Valid studentId is required" });
        }
        const basic = toAmount(basicSalary, { required: true });
        const allow = toAmount(allowances);
        const deduct = toAmount(deductions);
        for (const [label, value] of [['basicSalary', basic], ['allowances', allow], ['deductions', deduct]]) {
            if (!Number.isFinite(value) || value < 0) {
                return res.status(400).json({ success: false, error: `${label} must be a non-negative number` });
            }
        }
        const pay = new Date(payDate);
        if (!payDate || Number.isNaN(pay.getTime())) {
            return res.status(400).json({ success: false, error: "Valid payDate is required" });
        }
        const student = await Student.findById(studentId);
        if (!student) {
            return res.status(404).json({ success: false, error: "Student not found" });
        }
        // Number (not parseInt) so decimal amounts are preserved.
        const netSalary = Math.round((basic + allow - deduct) * 100) / 100;
        const newSalary = new Salary({
            studentId,
            basicSalary: basic,
            allowances: allow,
            deductions: deduct,
            netSalary,
            payDate: pay,
        });
        await newSalary.save();
        return res.status(200).json({ success: true, message: "Salary save successfully", salary: newSalary });
    } catch (error) {
        return handleError(res, error, "No Salary save server error");
    }
};

const getSalary = async (req, res) => {
    try {
        // Same /:id/:role shape as leave; role comes from the JWT.
        const student = await resolveStudentForRead(req, res);
        if (!student) return undefined;
        const salary = await Salary.find({ studentId: student._id }).populate('studentId', 'studentId');
        return res.status(200).json({ success: true, salary });
    } catch (error) {
        return handleError(res, error, "Salary get server error");
    }
};

export { addSalary, getSalary };
