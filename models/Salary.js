import mongoose from "mongoose";
import { Schema } from "mongoose";

const salarySchema = new Schema({
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    basicSalary: { type: Number, required: true },
    allowances: { type: Number },
    deductions: { type: Number },
    netSalary: { type: Number },
    payDate: { type: Date, required: true },
    createdAt: {type: Date, default: Date.now},
    updatedAt: {type: Date, default: Date.now}
})

const Salary = mongoose.model("Salary", salarySchema);

export default Salary
