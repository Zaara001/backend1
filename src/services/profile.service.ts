import { getDepartmentRole } from "../utils/roleUtil.js";
import { prisma } from "../config/prisma.js";
import { eachDayOfInterval, isWeekend, startOfMonth } from "date-fns";

const utcDate = (year: number, month: number, day: number): Date =>
  new Date(Date.UTC(year, month, day, 0, 0, 0, 0));

export const updateEmployeeNameService = async (
  userId: string,
  name: string,
) => {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Name cannot be empty");
  if (trimmed.length < 2) throw new Error("Name must be at least 2 characters");

  const user = await prisma.user.update({
    where: { id: userId },
    data: { name: trimmed },
  });

  return { fullName: user.name };
};

export const getEmployeeProfileService = async (userId: string) => {
  const now = new Date();

  // ── Fetch user + department ──
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { department: true },
  });

  if (!user) throw new Error("User not found");

  // ── Personal info ──
  const personalInfo = {
    fullName: user.name,
    employeeId: user.employeeId,
    email: user.email,
    department: user.department?.name ?? null,
    designation: user.designation ?? null,
    joinedDate: user.joinedDate
      ? new Date(user.joinedDate).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        })
      : new Date(user.createdAt).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }), // fallback to createdAt if joinedDate not set
    role: getDepartmentRole(user.department?.name || ""),
  };

  // ── Biometric info ──
  const biometricInfo = {
    fingerprintRegistered: user.fingerprintRegistered,
  };

  // ── Security info ──
  const security = {
    lastLogin: user.lastLogin
      ? new Date(user.lastLogin).toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
          timeZone: "Asia/Kolkata",
        })
      : null,
  };

  // ── Quick Stats (current month) ──
  const thisMonthStart = utcDate(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const thisMonthEnd = utcDate(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );

  const monthRecords = await prisma.attendance.findMany({
    where: {
      userId,
      date: { gte: thisMonthStart, lte: thisMonthEnd },
    },
  });

  // All-time records for total working days
  const allTimeRecords = await prisma.attendance.findMany({
    where: { userId },
  });

  const presentCount = monthRecords.filter(
    (r) => r.status === "PRESENT",
  ).length;

  // Working days this month so far (Mon–Fri)
  const workingDaysThisMonth = eachDayOfInterval({
    start: thisMonthStart,
    end: thisMonthEnd,
  }).filter((d) => !isWeekend(d)).length;

  // Attendance rate = present / working days this month
  const attendanceRate =
    workingDaysThisMonth === 0
      ? 0
      : Math.round((presentCount / workingDaysThisMonth) * 100);

  // Avg hours per day (records with both checkIn + checkOut this month)
  const withHours = monthRecords.filter((r) => r.checkIn && r.checkOut);
  const totalMinutes = withHours.reduce((sum, r) => {
    return (
      sum +
      (new Date(r.checkOut!).getTime() - new Date(r.checkIn!).getTime()) /
        (1000 * 60)
    );
  }, 0);
  const avgMinutes =
    withHours.length === 0 ? 0 : Math.round(totalMinutes / withHours.length);
  const avgHoursDay = `${Math.floor(avgMinutes / 60)}h ${String(avgMinutes % 60).padStart(2, "0")}m`;

  // Hours compliance = days where worked >= 9h / total present days
  const fullDays = withHours.filter((r) => (r.workingHours ?? 0) >= 9).length;
  const hoursCompliance =
    withHours.length === 0
      ? 100
      : Math.round((fullDays / withHours.length) * 100);

  // Total working days all time (days with PRESENT status)
  const totalWorkingDays = allTimeRecords.filter(
    (r) => r.status === "PRESENT",
  ).length;

  const quickStats = {
    attendanceRate, // e.g. 94  (shown as "94%")
    avgHoursDay, // e.g. "8h 42m"
    hoursCompliance, // e.g. 88  (shown as "88%") — days meeting 9h target
    totalWorkingDays, // e.g. 118 (shown as "118 days")
  };

  // ── Quick Export — uses existing attendance report export ──
  // Frontend calls these directly:
  // GET /api/attendance/report/export?month=X&year=Y&format=excel
  // GET /api/attendance/report/export?month=X&year=Y&format=pdf
  const quickExport = {
    currentMonth: now.getUTCMonth() + 1,
    currentYear: now.getUTCFullYear(),
    // Frontend uses these to build the export URLs
  };

  return {
    personalInfo,
    biometricInfo,
    security,
    quickStats,
    quickExport,
  };
};
