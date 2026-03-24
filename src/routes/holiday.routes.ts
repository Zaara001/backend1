import express from "express";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { getHolidays, checkDate } from "../controllers/holiday.controller.js";

const router = express.Router();

// GET /api/holidays          — full holiday list
router.get("/", verifyToken, getHolidays);

// GET /api/holidays/check?date=YYYY-MM-DD  — check a specific date
router.get("/check", verifyToken, checkDate);

export default router;
