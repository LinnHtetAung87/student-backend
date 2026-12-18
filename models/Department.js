import mongoose from "mongoose";
import Student from "./Student.js";
import Leave from "./Leave.js";
import Salary from "./Salary.js";
import User from "./User.js";

const departmentSchema = new mongoose.Schema({
    dep_name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
})

departmentSchema.pre("deleteOne", { document: true, query: false }, async function (next) {
    try {
        const students = await Student.find({ department: this._id })
        const stuIds = students.map(stu => stu._id)
        const userIds = students.map(stu => stu.userId).filter(Boolean)
        await Student.deleteMany({ department: this._id })
        await Leave.deleteMany({ studentId: { $in: stuIds } })
        await Salary.deleteMany({ studentId: { $in: stuIds } })
        // Also remove the students' login accounts, otherwise they are
        // orphaned users that can still sign in.
        if (userIds.length) {
            await User.deleteMany({ _id: { $in: userIds } })
        }
        next()
    } catch (error) {
        next(error)
    }
})

const Department = mongoose.model("Department", departmentSchema)

export default Department;
