import { Request, Response } from "express";
import {
  getAnalyticsService,
  getEmployeeAnalyticsService,
  getShortDaysService,
  getWeeklyPulseService,
  getDailyDetailService,
  getWeeklyHoursHealthService,
} from "../services/analytics.service.js";

// Admin analytics — GET /api/admin/analytics
export const getAnalyticsController = async (req: Request, res: Response) => {
  try {
    const data = await getAnalyticsService(req.query);
    res
      .status(200)
      .json({ success: true, message: "Analytics fetched successfully", data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Employee analytics — GET /api/user/analytics?range=6months
export const getEmployeeAnalyticsController = async (
  req: Request,
  res: Response,
) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId)
      return res.status(401).json({ success: false, message: "Unauthorized" });
    const range = (req.query.range as string) || "6months";
    const data = await getEmployeeAnalyticsService(userId, range);
    res
      .status(200)
      .json({ success: true, message: "Analytics fetched successfully", data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Short days — GET /api/admin/short-days
export const getShortDaysController = async (req: Request, res: Response) => {
  try {
    const data = await getShortDaysService(req.query as Record<string, string>);
    res.status(200).json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Weekly pulse — GET /api/admin/weekly-pulse
export const getWeeklyPulseController = async (req: Request, res: Response) => {
  try {
    const { month } = req.query as Record<string, string>;
    const data = await getWeeklyPulseService(month || undefined);
    res.status(200).json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Daily detail — GET /api/admin/daily-detail?date=2026-03-23&status=&department=&location=&search=
export const getDailyDetailController = async (req: Request, res: Response) => {
  try {
    const { date, status, department, location, search } = req.query as Record<
      string,
      string
    >;
    if (!date)
      return res
        .status(400)
        .json({ success: false, message: "date is required" });
    const data = await getDailyDetailService({
      date,
      status,
      department,
      location,
      search,
    });
    res.status(200).json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Weekly hours health — GET /api/admin/weekly-hours-health?department=&location=
export const getWeeklyHoursHealthController = async (
  req: Request,
  res: Response,
) => {
  try {
    const { department, location, week, weekOffset } = req.query as Record<string, string>;
    const data = await getWeeklyHoursHealthService({
      department,
      location,
      week: week === "current" || week === "last" ? week : undefined,
      weekOffset: weekOffset !== undefined ? parseInt(weekOffset, 10) : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};