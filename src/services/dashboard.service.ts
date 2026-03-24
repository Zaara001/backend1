import { getDepartmentRole } from "../utils/roleUtil.js";
import { prisma } from "../config/prisma.js";
import { AttendanceStatus } from "@prisma/client";
import { isHoliday } from "../config/holidays.js";

type ExtendedStatus =
  | "PRESENT"
  | "ABSENT"
  | "NOT_CHECKED_IN"
  | "WORKING"
  | "APPROVED";

// ================= HELPERS =================

// Public holidays — dates that should not count toward weekly/monthly targets

// Resolve working hours for any attendance record.
// 1. Normal: checkIn + checkOut → computed hours
// 2. Ongoing: checkIn only → live hours so far
// 3. Approved request: no checkIn, status=PRESENT → stored workingHours (9h default)
const resolveHours = (
  r: {
    checkIn: Date | null;
    checkOut: Date | null;
    status: string;
    workingHours: number | null;
  },
  now: Date,
): number => {
  if (r.checkIn && r.checkOut) {
    return Number(
      (
        (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
        (1000 * 60 * 60)
      ).toFixed(2),
    );
  }
  if (r.checkIn && !r.checkOut) {
    const diff = now.getTime() - new Date(r.checkIn).getTime();
    return diff > 0 ? Number((diff / (1000 * 60 * 60)).toFixed(2)) : 0;
  }
  if (r.status === "PRESENT" && !r.checkIn) {
    return r.workingHours ?? 9;
  }
  return 0;
};

// Resolve display status for any attendance record
const resolveDayStatus = (
  record:
    | { checkIn: Date | null; checkOut: Date | null; status: string }
    | null
    | undefined,
  isToday: boolean,
  past2PM: boolean,
): string => {
  if (!record) return isToday && !past2PM ? "NOT_CHECKED_IN" : "NO_RECORD";
  if (record.checkIn && !record.checkOut) return "WORKING";
  if (record.checkIn && record.checkOut) return record.status;
  if (record.status === "ABSENT") return "ABSENT";
  if (record.status === "PRESENT") return "APPROVED"; // approved request, no checkIn
  if (isToday) return "NOT_CHECKED_IN";
  return "NOT_CHECKED_IN";
};

const utcDate = (year: number, month: number, day: number): Date =>
  new Date(Date.UTC(year, month, day, 0, 0, 0, 0));

// Returns today's date at UTC midnight, but calculated using IST (UTC+5:30)
// This prevents the date from rolling back to yesterday during 00:00–05:29 IST
const utcToday = (): Date => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return utcDate(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
};

const utcStartOfMonth = (d: Date): Date =>
  utcDate(d.getUTCFullYear(), d.getUTCMonth(), 1);

const toDateStr = (d: Date): string => d.toISOString().split("T")[0];

// UTC-safe non-working day check — excludes weekends AND holidays
const isNonWorkingUTC = (d: Date): boolean => {
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return true;
  return isHoliday(d.toISOString().split("T")[0]);
};

// Get working days (Mon–Fri, excluding holidays) using UTC-safe loop
const getWorkingDaysBetween = (from: Date, to: Date): Date[] => {
  const days: Date[] = [];
  const cursor = new Date(from);
  while (cursor <= to) {
    if (!isNonWorkingUTC(cursor)) days.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
};

// Get last N working days going backwards from a given date (crosses month boundary)
// Excludes weekends AND holidays
const getLastNWorkingDays = (from: Date, n: number): Date[] => {
  const result: Date[] = [];
  const cursor = new Date(from);

  while (result.length < n) {
    if (!isNonWorkingUTC(cursor)) {
      result.unshift(new Date(cursor)); // add to front to keep ascending order
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  return result;
};

const formatTime = (date: Date | null): string | null => {
  if (!date) return null;
  return new Date(date).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
};

// ================= MAIN ENTRY POINT =================

export const getDashboardService = async (user: any) => {
  if (user.role === "ADMIN") return getAdminDashboard();
  if (user.role === "EMPLOYEE") return getEmployeeDashboard(user.id);
  throw new Error("Invalid role");
};

// ================= ADMIN DASHBOARD =================
// ⚠️ No changes — kept exactly as original

const getAdminDashboard = async () => {
  const now = new Date();
  const startOfDay = utcToday();

  // IST hour (to determine if 2 PM threshold has passed)
  const istHour = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).getUTCHours();
  const past2PM = istHour >= 14; // 2:00 PM IST

  const employees = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    include: { department: true },
  });

  const totalEmployees = employees.length;

  const todayAttendance = await prisma.attendance.findMany({
    where: { date: startOfDay },
  });

  // Last import log
  const lastImport = await prisma.importLog.findFirst({
    orderBy: { uploadedAt: "desc" },
    select: { uploadedAt: true },
  });

  const attendanceMap = new Map(todayAttendance.map((a) => [a.userId, a]));

  let present = 0;
  let absent = 0;
  let late = 0;
  let notCheckedIn = 0;

  const presentByLocation = { BANGALORE: 0, TRIVANDRUM: 0 };
  const absentByLocation = { BANGALORE: 0, TRIVANDRUM: 0 };
  const notCheckedInByLocation = { BANGALORE: 0, TRIVANDRUM: 0 };

  const liveAttendance = employees.map((emp) => {
    const a = attendanceMap.get(emp.id);

    let status: ExtendedStatus = "NOT_CHECKED_IN";
    let checkIn = null;
    let checkOut = null;
    let hours = 0;

    if (a) {
      checkIn = a.checkIn;
      checkOut = a.checkOut;

      if (a.status === "PRESENT") {
        if (a.checkIn && !a.checkOut) {
          status = "WORKING";
          const diffMs = new Date().getTime() - new Date(a.checkIn).getTime();
          hours = Number((diffMs / (1000 * 60 * 60)).toFixed(2));
        } else if (a.checkIn && a.checkOut) {
          status = a.status;
          hours = Number(
            (
              (new Date(a.checkOut!).getTime() -
                new Date(a.checkIn!).getTime()) /
              (1000 * 60 * 60)
            ).toFixed(2),
          );
        } else {
          status = "APPROVED" as ExtendedStatus;
        }
        if (a.status === "PRESENT") {
          present++;
          presentByLocation[emp.location as "BANGALORE" | "TRIVANDRUM"]++;
        } else late++;
      } else if (a.status === "ABSENT") {
        status = "ABSENT";
        absent++;
        absentByLocation[emp.location as "BANGALORE" | "TRIVANDRUM"]++;
      } else {
        // No checkIn or any other status → NOT_CHECKED_IN
        status = "NOT_CHECKED_IN";
        notCheckedIn++;
        notCheckedInByLocation[emp.location as "BANGALORE" | "TRIVANDRUM"]++;
      }
    } else {
      // No record at all → NOT_CHECKED_IN
      status = "NOT_CHECKED_IN";
      notCheckedIn++;
      notCheckedInByLocation[emp.location as "BANGALORE" | "TRIVANDRUM"]++;
    }

    return {
      name: emp.name,
      employeeId: emp.employeeId,
      department: emp.department?.name || "N/A",
      location: emp.location,
      checkIn,
      checkOut,
      hours,
      status,
    };
  });

  const departments = await prisma.department.findMany({
    include: { users: { where: { status: "ACTIVE" } } },
  });

  const departmentStats = await Promise.all(
    departments.map(async (dept) => {
      const total = dept.users.filter(
        (u: { status: string }) => u.status === "ACTIVE",
      ).length;
      const presentCount = await prisma.attendance.count({
        where: {
          date: startOfDay,
          user: { departmentId: dept.id, status: "ACTIVE" },
          checkIn: { not: null },
        },
      });
      return {
        department: dept.name,
        total,
        present: presentCount,
        attendanceRate:
          total === 0
            ? 0
            : Math.min(100, Math.round((presentCount / total) * 100)),
      };
    }),
  );

  // Build last 7 weekdays (skip Saturday=6, Sunday=0)
  const last5DaysTrend: { date: string; rate: number }[] = [];
  const todayUTC = utcToday();
  let offset = 0;
  while (last5DaysTrend.length < 5) {
    const d = new Date(todayUTC);
    d.setUTCDate(d.getUTCDate() - offset);
    offset++;
    const dow = d.getUTCDay(); // 0=Sun, 6=Sat
    if (isNonWorkingUTC(d)) continue;

    const presentCount = await prisma.attendance.count({
      where: {
        date: d,
        checkIn: { not: null },
        user: { status: "ACTIVE" },
      },
    });

    last5DaysTrend.unshift({
      date: d.toISOString().split("T")[0],
      rate:
        totalEmployees === 0
          ? 0
          : Math.min(100, Math.round((presentCount / totalEmployees) * 100)),
    });
  }

  const locationBreakdown = {
    BANGALORE: employees.filter((e) => e.location === "BANGALORE").length,
    TRIVANDRUM: employees.filter((e) => e.location === "TRIVANDRUM").length,
  };

  // On weekends / holidays → show 0 for all location breakdowns
  const isNonWorking = isNonWorkingUTC(startOfDay);
  // No import yet → present/absent are 0; notCheckedIn = only employees with no record today
  const hasImport = todayAttendance.length > 0;

  // Total employees breakdown always shows real counts — not affected by working day
  const safeLocationBreakdown = locationBreakdown;

  const safePresentByLocation =
    isNonWorking || !hasImport
      ? { BANGALORE: 0, TRIVANDRUM: 0 }
      : presentByLocation;

  const safeAbsentByLocation =
    isNonWorking || !hasImport
      ? { BANGALORE: 0, TRIVANDRUM: 0 }
      : absentByLocation;

  // notCheckedIn: only employees with no attendance record today (not everyone)
  const notCheckedInByLocationActual = isNonWorking
    ? { BANGALORE: 0, TRIVANDRUM: 0 }
    : employees.reduce(
        (acc, emp) => {
          if (!attendanceMap.has(emp.id)) {
            acc[emp.location as "BANGALORE" | "TRIVANDRUM"]++;
          }
          return acc;
        },
        { BANGALORE: 0, TRIVANDRUM: 0 },
      );

  return {
    summary: {
      totalEmployees,
      present,
      absent,
      late,
      notCheckedIn,
      locationBreakdown: safeLocationBreakdown,
      presentByLocation: safePresentByLocation,
      absentByLocation: safeAbsentByLocation,
      notCheckedInByLocation: notCheckedInByLocationActual,
    },
    liveAttendance,
    departmentStats,
    last5DaysTrend,
    lastImportAt: lastImport?.uploadedAt ?? null,
  };
};

// ================= EMPLOYEE DASHBOARD =================

const getEmployeeDashboard = async (userId: string) => {
  const now = new Date();
  const today = utcToday();

  // ── Employee profile ──
  const employee = await prisma.user.findUnique({
    where: { id: userId },
    include: { department: true },
  });
  if (!employee) throw new Error("Employee not found");

  // ── Today's record ──
  const todayRecord = await prisma.attendance.findFirst({
    where: { userId, date: today },
  });

  let hoursToday: number = 0;
  let todayStatus: ExtendedStatus = "NOT_CHECKED_IN";

  // IST hour — used for time-based logic
  const istHour = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).getUTCHours();
  const past2PM = istHour >= 14;

  if (todayRecord?.checkIn && todayRecord?.checkOut) {
    hoursToday = Number(
      (
        (new Date(todayRecord.checkOut).getTime() -
          new Date(todayRecord.checkIn).getTime()) /
        (1000 * 60 * 60)
      ).toFixed(2),
    );
    todayStatus = todayRecord.status;
  } else if (todayRecord?.checkIn) {
    const checkInMs = new Date(todayRecord.checkIn).getTime();
    const diffMs = now.getTime() - checkInMs;
    hoursToday =
      diffMs > 0 ? Number((diffMs / (1000 * 60 * 60)).toFixed(2)) : 0;
    todayStatus = "WORKING";
  } else if (todayRecord?.status === "PRESENT") {
    // Approved attendance request — no checkIn but confirmed by admin
    todayStatus = "APPROVED" as ExtendedStatus;
    hoursToday = todayRecord.workingHours ?? 9;
  } else if (todayRecord?.status === "ABSENT") {
    todayStatus = "ABSENT";
  } else {
    // No check-in data → always NOT_CHECKED_IN
    todayStatus = "NOT_CHECKED_IN";
  }

  // ── Date ranges ──
  const thisMonthStart = utcStartOfMonth(today);
  const thisMonthEnd = today;

  const lastMonthRef = new Date(
    Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth() - 1,
      today.getUTCDate(),
    ),
  );
  const lastMonthStart = utcStartOfMonth(lastMonthRef);
  const lastMonthDays = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0),
  ).getUTCDate();
  const lastMonthEnd = utcDate(
    lastMonthRef.getUTCFullYear(),
    lastMonthRef.getUTCMonth(),
    Math.min(today.getUTCDate(), lastMonthDays),
  );

  // ── Fetch records ──
  const [thisMonthRecords, lastMonthRecords] = await Promise.all([
    prisma.attendance.findMany({
      where: { userId, date: { gte: thisMonthStart, lte: thisMonthEnd } },
      orderBy: { date: "desc" },
    }),
    prisma.attendance.findMany({
      where: { userId, date: { gte: lastMonthStart, lte: lastMonthEnd } },
    }),
  ]);

  // ── Helper: avg hours ──
  const calcAvgHours = (records: typeof thisMonthRecords): number => {
    const presentRecords = records.filter((r) => r.status === "PRESENT");
    if (presentRecords.length === 0) return 0;
    const total = presentRecords.reduce(
      (sum, r) => sum + resolveHours(r, now),
      0,
    );
    return Number((total / presentRecords.length).toFixed(2));
  };

  // ── 1. Present Days ──
  const presentThis = thisMonthRecords.filter(
    (r) => r.status === "PRESENT",
  ).length;
  const presentLast = lastMonthRecords.filter(
    (r) => r.status === "PRESENT",
  ).length;

  // Compare as attendance rate (present / working days) to account for holidays
  // e.g. March has Yugadi but February doesn't — raw count comparison is unfair
  const workingDaysThis = getWorkingDaysBetween(
    thisMonthStart,
    thisMonthEnd,
  ).length;
  const workingDaysLast = getWorkingDaysBetween(
    lastMonthStart,
    lastMonthEnd,
  ).length;

  const rateThis =
    workingDaysThis === 0
      ? 0
      : Math.round((presentThis / workingDaysThis) * 100);
  const rateLast =
    workingDaysLast === 0
      ? 0
      : Math.round((presentLast / workingDaysLast) * 100);

  const presentDays = {
    count: presentThis,
    // Show rate-based change so holidays don't skew the comparison
    changeFromLastMonth: presentThis - presentLast,
    attendanceRateThis: rateThis,
    attendanceRateLast: rateLast,
    rateChange: rateThis - rateLast,
  };

  // ── 2. Avg Working Hours ──
  const avgHoursThis = calcAvgHours(thisMonthRecords);
  const avgHoursLast = calcAvgHours(lastMonthRecords);
  const avgWorkingHours = {
    hours: avgHoursThis,
    changeFromLastMonth: Number((avgHoursThis - avgHoursLast).toFixed(2)),
  };

  // ── 3. Weekly Hours Progress (current week Mon–today) ──
  const WEEKLY_TARGET = 45;
  const DAILY_TARGET = 9;

  // Find Monday of the current week (UTC)
  const todayUTCDay = today.getUTCDay(); // 0=Sun, 1=Mon ... 6=Sat
  const daysFromMonday = todayUTCDay === 0 ? 6 : todayUTCDay - 1;
  const weekStart = utcDate(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate() - daysFromMonday,
  );

  const weekRecords = await prisma.attendance.findMany({
    where: { userId, date: { gte: weekStart, lte: today } },
  });

  const todayStr = toDateStr(today);
  const todayIsAbsent = todayRecord?.status === "ABSENT";
  const todayIsWeekday = todayUTCDay >= 1 && todayUTCDay <= 5;

  // Count ABSENT days this week (past days only — today handled separately)
  const weekAbsentDaysPast = weekRecords.filter(
    (r) => toDateStr(new Date(r.date)) !== todayStr && r.status === "ABSENT",
  ).length;

  // Today counts as absent only if cron has confirmed it
  const weekAbsentDaysTotal = weekAbsentDaysPast + (todayIsAbsent ? 1 : 0);

  // Count public holidays in the FULL Mon–Fri week (not just up to today)
  // A holiday on Thu reduces the whole week's target even if today is Wed
  const weekEnd = utcDate(
    weekStart.getUTCFullYear(),
    weekStart.getUTCMonth(),
    weekStart.getUTCDate() + 4, // Friday of this week
  );
  const weekHolidayDays = (() => {
    let count = 0;
    const cursor = new Date(weekStart);
    while (cursor <= weekEnd) {
      const d = cursor.getUTCDay();
      const s = toDateStr(cursor);
      if (d >= 1 && d <= 5 && isHoliday(s)) count++;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return count;
  })();

  // Target = working days available this week × 9h (holidays reduce it, absences do NOT)
  // Absent days mean the employee missed work — they still had those hours to work
  const weekWorkingDays = 5 - weekHolidayDays; // Mon–Fri minus public holidays
  const weekTargetHours = Math.max(0, weekWorkingDays * DAILY_TARGET);

  // Hours worked = all completed past days (checkIn + checkOut) + today's contribution
  // Past week records that count as worked — includes approved requests (no checkIn but PRESENT)
  const weekPastCompletedRecords = weekRecords.filter(
    (r) =>
      toDateStr(new Date(r.date)) !== todayStr &&
      r.status === "PRESENT" &&
      !isHoliday(toDateStr(new Date(r.date))), // exclude holiday records from hours sum
  );

  const weekHoursWorkedPast = weekPastCompletedRecords.reduce(
    (sum, r) => sum + resolveHours(r, now),
    0,
  );

  // Today's contribution:
  // - checked out → completed hours
  // - currently working → live hours so far
  // - not checked in yet → 0 (today still counts in the 45h target above)
  // - confirmed absent → 0 (already subtracted from target above)
  let todayOngoingHours = 0;
  if (todayRecord?.checkIn && todayRecord?.checkOut) {
    todayOngoingHours =
      (new Date(todayRecord.checkOut).getTime() -
        new Date(todayRecord.checkIn).getTime()) /
      (1000 * 60 * 60);
  } else if (todayRecord?.checkIn && !todayRecord?.checkOut) {
    const diffMs =
      new Date().getTime() - new Date(todayRecord.checkIn).getTime();
    if (diffMs > 0) todayOngoingHours = diffMs / (1000 * 60 * 60);
  } else if (todayRecord?.status === "PRESENT" && !todayRecord?.checkIn) {
    // Approved request — no biometric checkIn, admin credited hours
    todayOngoingHours = todayRecord.workingHours ?? 9;
  }

  const weekHoursTotal = Number(
    (weekHoursWorkedPast + todayOngoingHours).toFixed(2),
  );

  const weekHoursRemaining = Number(
    Math.max(0, weekTargetHours - weekHoursTotal).toFixed(2),
  );

  // How many working days remain this week INCLUDING today if not yet checked out
  const todayIsWorkingDay =
    todayUTCDay >= 1 && todayUTCDay <= 5 && !isHoliday(todayStr);
  const todayStillOpen =
    todayIsWorkingDay &&
    !todayIsAbsent &&
    !(todayRecord?.checkIn && todayRecord?.checkOut); // not yet checked out

  // Days remaining = future days + (today if still open)
  const futureDaysRemaining = Math.max(0, 5 - (daysFromMonday + 1));
  const weekDaysRemaining = futureDaysRemaining + (todayStillOpen ? 1 : 0);
  const hoursNeededPerDay =
    weekDaysRemaining > 0
      ? Number((weekHoursRemaining / weekDaysRemaining).toFixed(2))
      : 0;

  const weeklyHoursProgress = {
    hoursWorked: weekHoursTotal,
    hoursRemaining: weekHoursRemaining,
    target: weekTargetHours,
    percentComplete:
      weekTargetHours === 0
        ? 100
        : Math.min(100, Math.round((weekHoursTotal / weekTargetHours) * 100)),
    weekDaysRemaining,
    hoursNeededPerDay,
  };

  // ── 4. Absent Days ──
  const absentThis = thisMonthRecords.filter(
    (r) => r.status === "ABSENT",
  ).length;
  const absentLast = lastMonthRecords.filter(
    (r) => r.status === "ABSENT",
  ).length;
  const absentDays = {
    count: absentThis,
    changeFromLastMonth: absentThis - absentLast,
  };

  // ── 5. Working Hours Last 5 Working Days ──
  // Goes backwards from today crossing month boundary if needed
  const last5WorkingDays = getLastNWorkingDays(today, 5);

  // Fetch attendance for these 5 days (may include last month days)
  const last5Start = last5WorkingDays[0];
  const last5End = last5WorkingDays[last5WorkingDays.length - 1];

  const last5Records = await prisma.attendance.findMany({
    where: { userId, date: { gte: last5Start, lte: last5End } },
  });

  const workingHoursLast5Days = last5WorkingDays.map((day) => {
    const dateStr = toDateStr(day);
    const record = last5Records.find(
      (r) => toDateStr(new Date(r.date)) === dateStr,
    );

    const hours = record ? resolveHours(record, now) : 0;
    const isThisToday = dateStr === todayStr;
    const dayStatus = resolveDayStatus(record, isThisToday, past2PM);

    return { date: dateStr, hours, status: dayStatus };
  });

  // ── 6. Attendance Distribution ──
  const totalWorkingDays = getWorkingDaysBetween(thisMonthStart, today).length;
  const attendanceDistribution = {
    present: presentThis,
    absent: absentThis,
    percentage:
      totalWorkingDays === 0
        ? 0
        : Math.min(100, Math.round((presentThis / totalWorkingDays) * 100)),
  };

  // ── 7. Attendance Timeline ──
  const attendanceTimeline = thisMonthRecords.map((r) => ({
    date: toDateStr(new Date(r.date)),
    status: r.status as ExtendedStatus,
  }));

  // ── 8. Recent Attendance (last 5) ──
  const recentAttendance = thisMonthRecords.slice(0, 5).map((r) => {
    const hours = resolveHours(r, now);
    const isApprovedNoCheckIn = r.status === "PRESENT" && !r.checkIn;
    const dateStr = toDateStr(new Date(r.date));
    const isRecordToday = dateStr === todayStr;

    let displayStatus: ExtendedStatus;
    if (r.checkIn && !r.checkOut) {
      displayStatus = "WORKING";
    } else if (isApprovedNoCheckIn) {
      displayStatus = "APPROVED";
    } else if (isRecordToday && !r.checkIn) {
      // Today with no check-in — always NOT_CHECKED_IN
      displayStatus = "NOT_CHECKED_IN";
    } else {
      displayStatus = r.status;
    }

    return {
      date: dateStr,
      checkIn: isApprovedNoCheckIn ? null : formatTime(r.checkIn),
      checkOut: isApprovedNoCheckIn ? null : formatTime(r.checkOut),
      hours,
      status: displayStatus,
    };
  });

  // ── 9. Hours Compliance Score (days where >= 9 hrs worked) ──
  const daysWithFullHours = thisMonthRecords.filter(
    (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) >= DAILY_TARGET,
  ).length;
  const daysWithShortHours = thisMonthRecords.filter(
    (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) < DAILY_TARGET,
  ).length;
  const totalCheckedIn = daysWithFullHours + daysWithShortHours;

  const hoursCompliance = {
    score:
      totalCheckedIn === 0
        ? 100
        : Math.round((daysWithFullHours / totalCheckedIn) * 100),
    fullDays: daysWithFullHours,
    shortDays: daysWithShortHours,
  };

  // ── 10. Monthly Hours Progress ──
  // Base target = all working days (Mon–Fri) from month start to today × 9h
  // Only confirmed ABSENT days subtract from that target
  const totalWorkingDaysMonth = getWorkingDaysBetween(
    thisMonthStart,
    today,
  ).length;

  const monthAbsentDaysPast = thisMonthRecords.filter(
    (r) => toDateStr(new Date(r.date)) !== todayStr && r.status === "ABSENT",
  ).length;
  const monthAbsentDaysTotal = monthAbsentDaysPast + (todayIsAbsent ? 1 : 0);

  const monthlyTargetHours = Math.max(
    0,
    totalWorkingDaysMonth * DAILY_TARGET - monthAbsentDaysTotal * DAILY_TARGET,
  );

  // Hours worked = all completed past days (checkIn + checkOut) + today's live hours
  const monthPastCompletedRecords = thisMonthRecords.filter(
    (r) => toDateStr(new Date(r.date)) !== todayStr && r.checkIn && r.checkOut,
  );
  const monthlyHoursWorkedPast = monthPastCompletedRecords.reduce(
    (sum, r) => sum + (r.workingHours ?? 0),
    0,
  );

  const monthlyHoursTotal = Number(
    (monthlyHoursWorkedPast + todayOngoingHours).toFixed(2),
  );

  const monthlyHoursDeficit = Number(
    Math.max(0, monthlyTargetHours - monthlyHoursTotal).toFixed(2),
  );
  const monthlyHoursSurplus = Number(
    Math.max(0, monthlyHoursTotal - monthlyTargetHours).toFixed(2),
  );

  const monthlyHoursProgress = {
    hoursWorked: monthlyHoursTotal,
    targetHours: monthlyTargetHours,
    hoursDeficit: monthlyHoursDeficit,
    hoursSurplus: monthlyHoursSurplus,
    daysTracked: totalWorkingDaysMonth - monthAbsentDaysTotal,
    percentComplete:
      monthlyTargetHours === 0
        ? 100
        : Math.min(
            100,
            Math.round((monthlyHoursTotal / monthlyTargetHours) * 100),
          ),
    onTrack: monthlyHoursDeficit === 0,
  };

  return {
    profile: {
      name: employee.name,
      employeeId: employee.employeeId,
      department: employee.department?.name || "N/A",
      role: getDepartmentRole(employee.department?.name || ""),
    },
    today: {
      checkIn: formatTime(todayRecord?.checkIn ?? null),
      checkOut: formatTime(todayRecord?.checkOut ?? null),
      hoursToday,
      status: todayStatus,
    },
    presentDays,
    avgWorkingHours,
    weeklyHoursProgress,
    absentDays,
    workingHoursLast5Days,
    attendanceDistribution,
    attendanceTimeline,
    recentAttendance,
    hoursCompliance,
    monthlyHoursProgress,
  };
};
