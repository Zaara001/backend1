import { Request, Response } from "express";
import {
  HOLIDAYS,
  getNonWorkingReason,
  isNonWorkingDay,
} from "../config/holidays.js";

// ─────────────────────────────────────────────
// GET /api/holidays
// Returns the full holiday list
// ─────────────────────────────────────────────
export const getHolidays = (req: Request, res: Response) => {
  const list = Object.entries(HOLIDAYS).map(([date, name]) => ({
    date,
    name,
  }));

  return res.status(200).json({
    success: true,
    data: list,
  });
};

// ─────────────────────────────────────────────
// GET /api/holidays/check?date=YYYY-MM-DD
// Checks if a specific date is a holiday or weekend
// ─────────────────────────────────────────────
export const checkDate = (req: Request, res: Response) => {
  const { date } = req.query;

  if (!date || typeof date !== "string") {
    return res.status(400).json({
      success: false,
      message: "Query param 'date' is required in YYYY-MM-DD format",
    });
  }

  // Validate date format
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({
      success: false,
      message: "Invalid date format. Use YYYY-MM-DD",
    });
  }

  const nonWorking = getNonWorkingReason(date);

  return res.status(200).json({
    success: true,
    data: {
      date,
      isWorkingDay: !isNonWorkingDay(date),
      nonWorkingDay: nonWorking ?? null,
    },
  });
};
