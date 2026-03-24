import { Request, Response } from "express";
import {
  getAttendanceCalendarService,
  getMonthlyReportService,
  exportMonthlyReportService,
  getAttendanceReportService,
  exportAttendanceReportService,
  type ReportMode,
} from "../services/attendance.service.js";

// GET /api/attendance/calendar?month=9&year=2025
export const getAttendanceCalendar = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const now = new Date();
    const month = parseInt(req.query.month as string) || now.getUTCMonth() + 1;
    const year = parseInt(req.query.year as string) || now.getUTCFullYear();

    if (month < 1 || month > 12) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid month. Must be 1–12." });
    }
    if (year < 2000 || year > 2100) {
      return res.status(400).json({ success: false, message: "Invalid year." });
    }

    const data = await getAttendanceCalendarService(userId, month, year);

    return res.status(200).json({
      success: true,
      message: "Attendance calendar fetched successfully",
      data,
    });
  } catch (error: any) {
    console.error("Attendance Calendar Error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch attendance calendar" });
  }
};

// GET /api/attendance/report?month=2&year=2026
export const getMonthlyReport = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId)
      return res.status(401).json({ success: false, message: "Unauthorized" });

    const now = new Date();
    const month = parseInt(req.query.month as string) || now.getUTCMonth() + 1;
    const year = parseInt(req.query.year as string) || now.getUTCFullYear();

    if (month < 1 || month > 12)
      return res
        .status(400)
        .json({ success: false, message: "Invalid month. Must be 1–12." });
    if (year < 2000 || year > 2100)
      return res.status(400).json({ success: false, message: "Invalid year." });

    const data = await getMonthlyReportService(userId, month, year);
    return res
      .status(200)
      .json({ success: true, message: "Monthly report fetched", data });
  } catch (error: any) {
    console.error("Monthly Report Error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch monthly report" });
  }
};

// GET /api/attendance/report/export?month=2&year=2026&format=excel
export const exportMonthlyReport = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId)
      return res.status(401).json({ success: false, message: "Unauthorized" });

    const now = new Date();
    const month = parseInt(req.query.month as string) || now.getUTCMonth() + 1;
    const year = parseInt(req.query.year as string) || now.getUTCFullYear();
    const format = (req.query.format as string) === "pdf" ? "pdf" : "excel";

    if (month < 1 || month > 12)
      return res
        .status(400)
        .json({ success: false, message: "Invalid month." });

    const file = await exportMonthlyReportService(userId, month, year, format);

    res.setHeader("Content-Type", file.contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${file.fileName}"`,
    );
    return res.send(file.buffer);
  } catch (error: any) {
    console.error("Export Error:", error);
    return res.status(500).json({ success: false, message: "Export failed" });
  }
};

// GET /api/attendance/report/v2?mode=today|day|range|month|year&date=&from=&to=&month=&year=
export const getAttendanceReport = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId)
      return res.status(401).json({ success: false, message: "Unauthorized" });

    const mode = (req.query.mode as ReportMode) || "month";
    const now = new Date();

    const params = {
      mode,
      date: req.query.date as string | undefined,
      from: req.query.from as string | undefined,
      to: req.query.to as string | undefined,
      month: req.query.month
        ? parseInt(req.query.month as string)
        : now.getUTCMonth() + 1,
      year: req.query.year
        ? parseInt(req.query.year as string)
        : now.getUTCFullYear(),
    };

    const data = await getAttendanceReportService(userId, params);
    return res
      .status(200)
      .json({ success: true, message: "Report fetched", data });
  } catch (error: any) {
    console.error("Attendance Report Error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch report" });
  }
};

// GET /api/attendance/report/export/v2?mode=...&format=excel|pdf
export const exportAttendanceReport = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId)
      return res.status(401).json({ success: false, message: "Unauthorized" });

    const mode = (req.query.mode as ReportMode) || "month";
    const format = (req.query.format as string) === "pdf" ? "pdf" : "excel";
    const now = new Date();

    const params = {
      mode,
      date: req.query.date as string | undefined,
      from: req.query.from as string | undefined,
      to: req.query.to as string | undefined,
      month: req.query.month
        ? parseInt(req.query.month as string)
        : now.getUTCMonth() + 1,
      year: req.query.year
        ? parseInt(req.query.year as string)
        : now.getUTCFullYear(),
    };

    const file = await exportAttendanceReportService(userId, params, format);
    res.setHeader("Content-Type", file.contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${file.fileName}"`,
    );
    return res.send(file.buffer);
  } catch (error: any) {
    console.error("Export Error:", error);
    return res.status(500).json({ success: false, message: "Export failed" });
  }
};
