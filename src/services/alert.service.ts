import { prisma } from "../config/prisma.js";
import { alertRepository } from "../repositories/alert.repository.js";
import { isHoliday } from "../config/holidays.js";

// ── Helpers ──

// UTC-safe working day check — excludes weekends AND holidays
const isNonWorkingUTC = (d: Date): boolean => {
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return true;
  return isHoliday(d.toISOString().split("T")[0]);
};

// IST-aware today
const istToday = (): Date => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );
};

// Count working days (Mon–Fri, excluding holidays) using UTC-safe loop
const countWorkingDays = (from: Date, to: Date): number => {
  let count = 0;
  const cur = new Date(from);
  while (cur <= to) {
    if (!isNonWorkingUTC(cur)) count++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
};

// ── Alert Checks ──

const checkDeptAttendance = async () => {
  const settings = await prisma.alertSetting.findFirst();
  if (!settings?.deptBelowThresholdEnabled) return;

  const thresholds = await prisma.thresholdConfig.findFirst();
  const minRate = thresholds?.minAttendanceRate ?? 70;
  const now = istToday();

  // Skip if today itself is a non-working day
  if (isNonWorkingUTC(now)) return;

  const fromDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const workingDays = countWorkingDays(fromDate, now);
  if (workingDays === 0) return;

  const departments = await prisma.department.findMany({
    include: { users: { where: { status: "ACTIVE" } } },
  });

  for (const dept of departments) {
    if (dept.users.length === 0) continue;

    const userIds = dept.users.map((u) => u.id);
    const presentCount = await prisma.attendance.count({
      where: {
        userId: { in: userIds },
        date: { gte: fromDate, lte: now },
        status: { in: ["PRESENT"] },
      },
    });

    const rate = Math.round(
      (presentCount / (dept.users.length * workingDays)) * 100,
    );

    if (rate < minRate) {
      const title = `Department Below ${minRate}% Threshold`;
      const exists = await alertRepository.findUnresolved(title, dept.id);
      if (exists) continue;

      await alertRepository.create({
        type: "CRITICAL",
        category: "DEPARTMENT",
        title,
        message: `${dept.name} Department attendance has fallen to ${rate}% — below the ${minRate}% minimum threshold. Immediate review required.`,
        entityId: dept.id,
        entityType: "DEPARTMENT",
      });
    }
  }
};

const checkConsecutiveAbsences = async () => {
  const settings = await prisma.alertSetting.findFirst();
  if (!settings?.employeeAbsentEnabled) return;

  const thresholds = await prisma.thresholdConfig.findFirst();
  const required = thresholds?.consecutiveAbsenceDays ?? 3;

  const employees = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    include: { department: true },
  });

  const now = istToday();

  // Skip if today is a non-working day
  if (isNonWorkingUTC(now)) return;

  for (const emp of employees) {
    const records = await prisma.attendance.findMany({
      where: { userId: emp.id },
      orderBy: { date: "desc" },
      take: required * 3,
    });

    let consecutiveAbsent = 0;
    const checkDate = new Date(now);
    checkDate.setUTCDate(checkDate.getUTCDate() - 1);

    for (let i = 0; i < required * 3; i++) {
      // Skip weekends AND holidays
      if (isNonWorkingUTC(checkDate)) {
        checkDate.setUTCDate(checkDate.getUTCDate() - 1);
        continue;
      }

      const checkDateStr = checkDate.toISOString().split("T")[0];
      const record = records.find(
        (r) => new Date(r.date).toISOString().split("T")[0] === checkDateStr,
      );

      if (record?.status === "ABSENT") {
        consecutiveAbsent++;
      } else {
        break;
      }

      if (consecutiveAbsent >= required) break;
      checkDate.setUTCDate(checkDate.getUTCDate() - 1);
    }

    if (consecutiveAbsent >= required) {
      const title = `Employee ${consecutiveAbsent} Days Absent`;
      const exists = await alertRepository.findUnresolved(title, emp.id);
      if (exists) continue;

      await alertRepository.create({
        type: "CRITICAL",
        category: "EMPLOYEE",
        title,
        message: `${emp.name} (${emp.employeeId}, ${emp.department.name}) has been absent for ${consecutiveAbsent} consecutive working days without any leave record in the system.`,
        entityId: emp.id,
        entityType: "EMPLOYEE",
      });
    }
  }
};

// ── Check departments with many short working days (<9h) this week ──
const checkShortWorkingDays = async () => {
  const thresholds = await prisma.thresholdConfig.findFirst();
  const weeklyTarget = thresholds?.weeklyHoursTarget ?? 45;

  const now = istToday();

  // Skip if today is a non-working day
  if (isNonWorkingUTC(now)) return;

  // Monday of current week (UTC-safe)
  const dayOfWeek = now.getUTCDay();
  const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const weekStart = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() - daysFromMonday,
    ),
  );

  const departments = await prisma.department.findMany({
    include: { users: { where: { status: "ACTIVE" } } },
  });

  for (const dept of departments) {
    if (dept.users.length === 0) continue;

    const userIds = dept.users.map((u) => u.id);
    const records = await prisma.attendance.findMany({
      where: { userId: { in: userIds }, date: { gte: weekStart, lte: now } },
    });

    // Flag employees who have worked < weeklyTarget hours so far this week
    const hoursByUser = new Map<string, number>();
    for (const r of records) {
      if (r.checkIn && r.checkOut) {
        const hrs =
          (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
          (1000 * 60 * 60);
        hoursByUser.set(r.userId, (hoursByUser.get(r.userId) ?? 0) + hrs);
      }
    }

    // Only alert on Fridays (end of week) if dept avg is significantly below 45h
    if (dayOfWeek !== 5) continue;

    const totalHours = [...hoursByUser.values()].reduce((s, h) => s + h, 0);
    const avgWeeklyHours =
      hoursByUser.size === 0 ? 0 : totalHours / hoursByUser.size;

    if (avgWeeklyHours < weeklyTarget * 0.8) {
      const title = `Low weekly hours in ${dept.name}`;
      const exists = await alertRepository.findUnresolved(title, dept.id);
      if (exists) continue;

      await alertRepository.create({
        type: "WARNING",
        category: "DEPARTMENT",
        title,
        message: `${dept.name} department average this week is ${avgWeeklyHours.toFixed(1)}h — below the ${weeklyTarget}h target.`,
        entityId: dept.id,
        entityType: "DEPARTMENT",
      });
    }
  }
};

// ── Cron Entry Points ──

export const runDailyAlertChecks = async () => {
  console.log("🔔 Running daily alert checks...");
  await Promise.allSettled([
    checkDeptAttendance(),
    checkConsecutiveAbsences(),
    checkShortWorkingDays(),
  ]);
  console.log("✅ Daily alert checks complete.");
};

export const generateMonthlyReportAlert = async () => {
  const settings = await prisma.alertSetting.findFirst();
  if (!settings?.monthlyReportEnabled) return;

  const lastMonth = new Date();
  lastMonth.setMonth(lastMonth.getMonth() - 1);
  const monthName = lastMonth.toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });
  const title = `${monthName} Monthly Report Ready`;

  const exists = await alertRepository.findUnresolved(title);
  if (exists) return;

  await alertRepository.create({
    type: "INFO",
    category: "SYSTEM",
    title,
    message: `${monthName} attendance report has been generated and is ready for download.`,
    entityType: "SYSTEM",
  });
};

// ── API Services ──

export const getAlertDashboardService = async (query: any) => {
  const filter =
    (query.filter as string)?.toUpperCase() === "UNREAD" ? "UNREAD" : "ALL";
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;
  return alertRepository.getDashboard(filter, page, limit);
};

export const markAllReadService = async () => {
  return alertRepository.markAllRead();
};

export const resolveAlertService = async (id: string) => {
  const alert = await alertRepository.findById(id);
  if (!alert) throw new Error("Alert not found");
  if (alert.isResolved) throw new Error("Alert is already resolved");
  return alertRepository.resolve(id);
};

export const updateSettingsService = async (data: {
  deptBelowThresholdEnabled?: boolean;
  employeeAbsentEnabled?: boolean;
  newUserEnabled?: boolean;
  monthlyReportEnabled?: boolean;
}) => {
  return alertRepository.updateSettings(data);
};

export const updateThresholdsService = async (data: {
  minAttendanceRate?: number;
  weeklyHoursTarget?: number;
  consecutiveAbsenceDays?: number;
}) => {
  return alertRepository.updateThresholds(data);
};
