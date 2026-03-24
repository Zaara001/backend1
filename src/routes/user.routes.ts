import { Router } from "express";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { isUser } from "../middlewares/role.middleware.js";
import {
  getAttendanceCalendar,
  getMonthlyReport,
  exportMonthlyReport,
  getAttendanceReport,
  exportAttendanceReport,
} from "../controllers/attendance.controller.js";
import { getEmployeeAnalyticsController } from "../controllers/analytics.controller.js";
import {
  getEmployeeProfile,
  updateEmployeeName,
} from "../controllers/profile.controller.js";
import {
  submitRequest,
  getTodayRequest,
} from "../controllers/attendanceRequest.controller.js";
import { getUserPageAccess } from "../controllers/pageAccess.controller.js";
import {
  getUserNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from "../controllers/notification.controller.js";

const router = Router();

router.get("/page-access", verifyToken, isUser, getUserPageAccess);
router.get("/attendance", verifyToken, isUser, getAttendanceCalendar);
router.get("/attendance/export", verifyToken, isUser, exportMonthlyReport);
router.get("/attendance/report/v2", verifyToken, isUser, getAttendanceReport);
router.get(
  "/attendance/export/v2",
  verifyToken,
  isUser,
  exportAttendanceReport,
);
router.get("/attendance/report", verifyToken, isUser, getMonthlyReport);
router.get("/attendance/request/today", verifyToken, isUser, getTodayRequest);
router.post("/attendance/request", verifyToken, isUser, submitRequest);
router.get("/analytics", verifyToken, isUser, getEmployeeAnalyticsController);
router.get("/profile", verifyToken, isUser, getEmployeeProfile);
router.patch("/profile/name", verifyToken, isUser, updateEmployeeName);

// ── Notifications ──
// NOTE: /read-all must be registered BEFORE /:id/read to avoid Express
// matching "read-all" as a dynamic :id parameter
router.get("/notifications", verifyToken, isUser, getUserNotifications);
router.patch(
  "/notifications/read-all",
  verifyToken,
  isUser,
  markAllNotificationsRead,
);
router.patch(
  "/notifications/:id/read",
  verifyToken,
  isUser,
  markNotificationRead,
);

export default router;
