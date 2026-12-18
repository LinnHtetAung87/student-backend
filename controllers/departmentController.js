import Department from "../models/Department.js";
import { isValidObjectId, handleError } from "../utils/http.js";

const validateDepartmentBody = (body = {}) => {
    const dep_name = typeof body.dep_name === 'string' ? body.dep_name.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : body.description;
    if (!dep_name) return { error: 'Department name is required' };
    if (description !== undefined && typeof description !== 'string') {
        return { error: 'Description must be text' };
    }
    return { dep_name, description };
};

const addDepartment = async (req, res) => {
    try {
        const { dep_name, description, error } = validateDepartmentBody(req.body);
        if (error) return res.status(400).json({ success: false, error });
        const newDep = new Department({ dep_name, description });
        await newDep.save();
        return res.status(200).json({ success: true, department: newDep });
    } catch (error) {
        return handleError(res, error, "add department server error");
    }
};

const getDepartments = async (req, res) => {
    try {
        const departments = await Department.find();
        return res.status(200).json({ success: true, departments });
    } catch (error) {
        return handleError(res, error, "Error fetching departments from server");
    }
};

const getDepartment = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, error: "Invalid department id" });
        }
        const department = await Department.findById(id);
        if (!department) {
            return res.status(404).json({ success: false, error: "Department not found" });
        }
        return res.status(200).json({ success: true, department });
    } catch (error) {
        return handleError(res, error, "get departments from server error");
    }
};

const updateDepartment = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, error: "Invalid department id" });
        }
        const { dep_name, description, error } = validateDepartmentBody(req.body);
        if (error) return res.status(400).json({ success: false, error });
        const updateDep = await Department.findByIdAndUpdate(
            { _id: id },
            { dep_name, description, updatedAt: new Date() },
            { new: true, runValidators: true }
        );
        if (!updateDep) {
            return res.status(404).json({ success: false, error: "Department not found" });
        }
        return res.status(200).json({ success: true, updateDep, department: updateDep });
    } catch (error) {
        return handleError(res, error, "edit departments from server error");
    }
};

const deleteDepartment = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, error: "Invalid department id" });
        }
        const deleteDep = await Department.findById(id);
        if (!deleteDep) {
            return res.status(404).json({ success: false, error: "Department not found" });
        }
        // Document deleteOne so the cascade hook (students, leaves,
        // salaries, user accounts) runs.
        await deleteDep.deleteOne();
        return res.status(200).json({ success: true, deleteDep });
    } catch (error) {
        return handleError(res, error, "delete departments from server error");
    }
};

export { addDepartment, getDepartments, getDepartment, updateDepartment, deleteDepartment };
