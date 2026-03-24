import { Request, Response } from "express";
import {
  getUsersService,
  deactivateUserService,
} from "../services/userManagement.service.js";

// GET /api/admin/users?search=&department=&status=&page=&limit=
export const getUsers = async (req: Request, res: Response) => {
  try {
    const result = await getUsersService(req.query);
    res.status(200).json({ success: true, ...result });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/admin/users/:id/deactivate
export const deactivateUser = async (req: Request, res: Response) => {
  try {
    const requesterId = (req as any).user?.id;
    await deactivateUserService(req.params.id as string, requesterId);
    res.status(200).json({
      success: true,
      message: "User deactivated successfully.",
    });
  } catch (error: any) {
    const status =
      error.message === "User not found"
        ? 404
        : error.message === "User is already inactive." ||
            error.message === "You cannot deactivate your own account."
          ? 400
          : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};
