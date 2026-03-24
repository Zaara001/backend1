import { Request, Response } from "express";
import {
  submitAttendanceRequestService,
  getTodayRequestService,
  getAttendanceRequestsService,
  reviewAttendanceRequestService,
} from "../services/attendanceRequest.service.js";
import { pushRequestNotification } from "../services/notification.service.js";

// ── EMPLOYEE: POST /api/user/attendance/request ──
export const submitRequest = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const { reason, date } = req.body as { reason: string; date?: string };

    const request = await submitAttendanceRequestService(userId, reason, date);
    return res.status(201).json({ success: true, data: request });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to submit request";
    return res.status(400).json({ success: false, message });
  }
};

// ── EMPLOYEE: GET /api/user/attendance/request/today ──
export const getTodayRequest = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const { date } = req.query as { date?: string };
    const request = await getTodayRequestService(userId, date);
    return res.status(200).json({ success: true, data: request });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch request";
    return res.status(500).json({ success: false, message });
  }
};

// ── ADMIN: GET /api/admin/requests ──
export const getRequests = async (req: Request, res: Response) => {
  try {
    const { status } = req.query as { status?: string };
    const requests = await getAttendanceRequestsService(status);
    return res.status(200).json({ success: true, data: requests });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch requests";
    return res.status(500).json({ success: false, message });
  }
};

// ── ADMIN: PATCH /api/admin/requests/:id/review ──
export const reviewRequest = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const { action, adminNote } = req.body as {
      action: "APPROVED" | "REJECTED";
      adminNote?: string;
    };

    if (!["APPROVED", "REJECTED"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Action must be APPROVED or REJECTED",
      });
    }

    const updated = await reviewAttendanceRequestService(id, action, adminNote);

    // Instantly push notification to employee — don't wait for them to open notifications
    await pushRequestNotification(
      updated.userId,
      updated.id,
      updated.date,
      action,
      adminNote,
    );

    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to review request";
    return res.status(400).json({ success: false, message });
  }
};
