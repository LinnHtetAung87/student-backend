import Salary from "../models/Salary.js"
import Student from "../models/Student.js"

const addSalary = async (req, res) => {
    try {
        const { studentId, basicSalary, allowances, deductions, payDate } = req.body
        const totalSalary = 
        (parseInt(basicSalary) || 0) +
        (parseInt(allowances) || 0) -
        (parseInt(deductions) || 0);

        // const totalSalary = parseInt(basicSalary) + parseInt(allowances) - parseInt(deductions)
        const newSalary = new Salary({
            studentId,
            basicSalary,
            allowances,
            deductions,
            netSalary: totalSalary,
            payDate
        })
        await newSalary.save()
        return res.status(200).json({ success: true, message: "Salary save successfully" });
    } catch (error) {
        console.error("❌ Error saving salary:", error);
        return res.status(500).json({ success: false, error: "No Salary save server error" });
    
    }
}

const getSalary = async (req, res) => {
    try {
        const {id, role} = req.params;
        let salary
        if (role === "admin") {
            salary = await Salary.find({studentId: id}).populate('studentId', 'studentId')
        } else {
            const student = await Student.findOne({userId: id})
            salary = await Salary.find({studentId: student._id}).populate('studentId', 'studentId')
        }

        // if (!salary || salary.length < 1)

        return res.status(200).json({ success: true, salary });
    } catch (error) {
        console.error("❌ Error get salary:", error);
        return res.status(500).json({ success: false, error: "Salary get server error" });
    }
}

export { addSalary, getSalary }
