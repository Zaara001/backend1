import express from "express";
import multer from "multer";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { isAdmin } from "../middlewares/role.middleware.js";
import { importBiometricFile } from "../controllers/import.controller.js";
import {
  getDepartmentReportController,
  getDepartments,
  addDepartment,
} from "../controllers/department.controller.js";

import {
  getEmployees,
  getEmployeeById,
  getStatBreakdown,
} from "../controllers/employee.controller.js";
import {
  getAnalyticsController,
  getShortDaysController,
  getWeeklyPulseController,
  getDailyDetailController,
  getWeeklyHoursHealthController,
} from "../controllers/analytics.controller.js";
import { exportReportController } from "../controllers/export.controller.js";
import {
  getUsers,
  deactivateUser,
} from "../controllers/userManagement.controller.js";
import {
  getAlertDashboard,
  markAllRead,
  resolveAlert,
  updateSettings,
  updateThresholds,
} from "../controllers/alert.controller.js";
import {
  getPageAccess,
  upsertPageAccess,
  deletePageAccess,
} from "../controllers/pageAccess.controller.js";
import {
  getRequests,
  reviewRequest,
} from "../controllers/attendanceRequest.controller.js";
import { getEmployeeProfile } from "../controllers/profile.controller.js";

const router = express.Router();

// Multer — store file in memory (no disk writes), max 10MB
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.get("/employees", verifyToken, isAdmin, getEmployees);
router.get("/employees/:id", verifyToken, isAdmin, getEmployeeById);
router.get("/stat-breakdown", verifyToken, isAdmin, getStatBreakdown);
router.get(
  "/department-report",
  verifyToken,
  isAdmin,
  getDepartmentReportController,
);
router.get("/analytics", verifyToken, isAdmin, getAnalyticsController);
router.get("/short-days", verifyToken, isAdmin, getShortDaysController);
router.get("/weekly-pulse", verifyToken, isAdmin, getWeeklyPulseController);
router.get("/daily-detail", verifyToken, isAdmin, getDailyDetailController);
router.get(
  "/weekly-hours-health",
  verifyToken,
  isAdmin,
  getWeeklyHoursHealthController,
);
router.post("/export", verifyToken, isAdmin, exportReportController);
router.post(
  "/import",
  verifyToken,
  isAdmin,
  upload.single("file"),
  importBiometricFile,
);

router.get("/user-management", verifyToken, isAdmin, getUsers);
router.patch(
  "/user-management/:id/deactivate",
  verifyToken,
  isAdmin,
  deactivateUser,
);

router.get("/alert", verifyToken, isAdmin, getAlertDashboard);
router.patch("/alert/read-all", verifyToken, isAdmin, markAllRead);
router.patch("/alert/:id/resolve", verifyToken, isAdmin, resolveAlert);
router.put("/alert/settings", verifyToken, isAdmin, updateSettings);
router.put("/alert/thresholds", verifyToken, isAdmin, updateThresholds);

// ── Department Management ──
router.get("/departments", verifyToken, isAdmin, getDepartments);
router.post("/departments", verifyToken, isAdmin, addDepartment);

// ── Admin Settings: Page Access ──
router.get("/settings/page-access", verifyToken, isAdmin, getPageAccess);
router.post("/settings/page-access", verifyToken, isAdmin, upsertPageAccess);
router.delete(
  "/settings/page-access/:id",
  verifyToken,
  isAdmin,
  deletePageAccess,
);

// ── Admin Profile ──
router.get("/profile", verifyToken, isAdmin, getEmployeeProfile);

// ── Attendance Requests ──
router.get("/requests", verifyToken, isAdmin, getRequests);
router.patch("/requests/:id/review", verifyToken, isAdmin, reviewRequest);

export default router;