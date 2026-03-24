import { Request, Response } from "express";
import {
  getUserNotificationsService,
  markNotificationReadService,
  markAllNotificationsReadService,
} from "../services/notification.service.js";

// ── USER: GET /api/user/notifications ──
export const getUserNotifications = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const notifications = await getUserNotificationsService(userId);
    return res.status(200).json({ success: true, data: notifications });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch notifications";
    return res.status(500).json({ success: false, message });
  }
};

// ── USER: PATCH /api/user/notifications/:id/read ──
// ── USER: PATCH /api/user/notifications/:id/read ──
export const markNotificationRead = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const id = req.params.id as string; // ✅ req.params.id is always a string for named params
    const notification = await markNotificationReadService(id, userId);
    return res.status(200).json({ success: true, data: notification });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to mark notification as read";
    return res.status(400).json({ success: false, message });
  }
};

// ── USER: PATCH /api/user/notifications/read-all ──
export const markAllNotificationsRead = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    await markAllNotificationsReadService(userId);
    return res.status(200).json({ success: true });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to mark all notifications as read";
    return res.status(500).json({ success: false, message });
  }
};
