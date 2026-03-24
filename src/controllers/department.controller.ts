import { Request, Response } from "express";
import { getDepartmentReportService } from "../services/department.service.js";

export const getDepartmentReportController = async (
  req: Request,
  res: Response,
) => {
  try {
    // ✅ No params needed
    const data = await getDepartmentReportService();

    return res.status(200).json({
      success: true,
      message: "Department report fetched successfully",
      data,
    });
  } catch (error: any) {
    console.error("Department Report Error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
};

import {
  getDepartmentsService,
  addDepartmentService,
} from "../services/department.service.js";

// ─────────────────────────────────────────────
// GET /api/admin/departments
// ─────────────────────────────────────────────
export const getDepartments = async (req: Request, res: Response) => {
  try {
    const data = await getDepartmentsService();
    return res.status(200).json({ success: true, data });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ─────────────────────────────────────────────
// POST /api/admin/departments
// Body: { name: string }
// ─────────────────────────────────────────────
export const addDepartment = async (req: Request, res: Response) => {
  try {
    const { name } = req.body;
    const department = await addDepartmentService(name);
    return res.status(201).json({
      success: true,
      message: `Department "${department.name}" created successfully.`,
      data: department,
    });
  } catch (error: any) {
    const status = error.message.includes("already exists") ? 409 : 400;
    return res.status(status).json({ success: false, message: error.message });
  }
};
