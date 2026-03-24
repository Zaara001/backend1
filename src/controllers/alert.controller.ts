import { Request, Response } from "express";
import {
  getAlertDashboardService,
  markAllReadService,
  resolveAlertService,
  updateSettingsService,
  updateThresholdsService,
} from "../services/alert.service.js";

// GET /api/admin/alerts?filter=ALL|UNREAD&page=1&limit=10
// Returns: summary + list + settings + thresholds in one response
export const getAlertDashboard = async (req: Request, res: Response) => {
  try {
    const result = await getAlertDashboardService(req.query);
    res.status(200).json({ success: true, ...result });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/admin/alerts/read-all
export const markAllRead = async (req: Request, res: Response) => {
  try {
    await markAllReadService();
    res
      .status(200)
      .json({ success: true, message: "All alerts marked as read." });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/admin/alerts/:id/resolve
export const resolveAlert = async (req: Request, res: Response) => {
  try {
    const data = await resolveAlertService(req.params.id as string);
    res.status(200).json({ success: true, message: "Alert resolved.", data });
  } catch (error: any) {
    const status =
      error.message === "Alert not found"
        ? 404
        : error.message === "Alert is already resolved"
          ? 400
          : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

// PUT /api/admin/alerts/settings
export const updateSettings = async (req: Request, res: Response) => {
  try {
    const data = await updateSettingsService(req.body);
    res.status(200).json({ success: true, message: "Settings updated.", data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PUT /api/admin/alerts/thresholds
export const updateThresholds = async (req: Request, res: Response) => {
  try {
    const data = await updateThresholdsService(req.body);
    res
      .status(200)
      .json({ success: true, message: "Thresholds updated.", data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
