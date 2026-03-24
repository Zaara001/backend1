import { Request, Response } from "express";
import {
  getEmployeeProfileService,
  updateEmployeeNameService,
} from "../services/profile.service.js";

// GET /api/user/profile
export const getEmployeeProfile = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId)
      return res.status(401).json({ success: false, message: "Unauthorized" });

    const data = await getEmployeeProfileService(userId);

    return res.status(200).json({
      success: true,
      message: "Profile fetched successfully",
      data,
    });
  } catch (error: any) {
    console.error("Profile Error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch profile" });
  }
};

// PATCH /api/user/profile/name
export const updateEmployeeName = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId)
      return res.status(401).json({ success: false, message: "Unauthorized" });

    const { name } = req.body;
    if (!name)
      return res
        .status(400)
        .json({ success: false, message: "Name is required" });

    const data = await updateEmployeeNameService(userId, name);

    return res.status(200).json({
      success: true,
      message: "Name updated successfully",
      data,
    });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error.message });
  }
};
