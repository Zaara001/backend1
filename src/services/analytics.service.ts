import { prisma } from "../config/prisma.js";
import { isHoliday } from "../config/holidays.js";

// ── Pure UTC helpers replacing date-fns (no external dependency) ──
const isUTCWeekend = (d: Date): boolean => {
  const day = d.getUTCDay();
  return day === 0 || day === 6;
};

// Returns true if date is a non-working day (weekend OR holiday)
const isNonWorking = (d: Date): boolean => {
  const dateStr = d.toISOString().split("T")[0];
  return isUTCWeekend(d) || isHoliday(dateStr);
};

const countWorkingDays = (start: Date, end: Date): number => {
  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    if (!isNonWorking(cur)) count++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
};

const getWorkingDaysInRange = (start: Date, end: Date): Date[] => {
  const days: Date[] = [];
  const cur = new Date(start);
  while (cur <= end) {
    if (!isNonWorking(cur)) days.push(new Date(cur));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return days;
};

// ================= HELPERS =================

const utcDate = (year: number, month: number, day: number): Date =>
  new Date(Date.UTC(year, month, day, 0, 0, 0, 0));

const istToday = (): Date => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return utcDate(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
};

const toDateStr = (d: Date): string => d.toISOString().split("T")[0];

// ================= ADMIN ANALYTICS SERVICE =================

export const getAnalyticsService = async (query: any) => {
  const { month } = query;
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);

  // ── Date setup ──
  const startOfMonth = month
    ? new Date(`${month}-01T00:00:00Z`)
    : utcDate(ist.getUTCFullYear(), ist.getUTCMonth(), 1);

  const endOfMonth = new Date(startOfMonth);
  endOfMonth.setUTCMonth(endOfMonth.getUTCMonth() + 1);

  const isCurrentMonth =
    startOfMonth.getUTCFullYear() === ist.getUTCFullYear() &&
    startOfMonth.getUTCMonth() === ist.getUTCMonth();

  const rangeEnd = isCurrentMonth
    ? istToday()
    : new Date(endOfMonth.getTime() - 1);

  // ── Total active employees ──
  const totalEmployees = await prisma.user.count({
    where: { status: "ACTIVE" },
  });

  // ── Working days in selected month range ──
  const workingDaysInMonth = countWorkingDays(startOfMonth, rangeEnd);

  // ── calcStats: rates are per-slot (employee × working day), capped at 100% ──
  // slots = max(distinctUsersInRecords, currentActiveEmployees) × workingDays
  // This prevents >100% when historical data has more employees than current active count
  const calcStats = (
    records: any[],
    workDays: number,
    baseEmployeeCount: number,
  ) => {
    let present = 0,
      absent = 0,
      totalHours = 0,
      shortDays = 0;
    records.forEach((a) => {
      if (a.status === "PRESENT") present++;
      else if (a.status === "ABSENT") absent++;
      let hours = 0;
      if (a.checkIn && a.checkOut) {
        hours =
          (new Date(a.checkOut).getTime() - new Date(a.checkIn).getTime()) /
          (1000 * 60 * 60);
        if (hours < 9) shortDays++;
      } else if (a.checkIn && !a.checkOut) {
        hours =
          (now.getTime() - new Date(a.checkIn).getTime()) / (1000 * 60 * 60);
      }
      totalHours += hours;
    });
    // Always divide by baseEmployeeCount * workDays (fixed denominator), cap at 100%
    const slots = baseEmployeeCount * workDays;
    const attendanceRate =
      slots === 0 ? 0 : Math.min(100, Math.round((present / slots) * 100));
    const avgHours =
      present === 0 ? 0 : Number((totalHours / present).toFixed(2));
    const shortDayRate =
      slots === 0 ? 0 : Math.min(100, Math.round((shortDays / slots) * 100));
    const absenteeismRate =
      slots === 0 ? 0 : Math.min(100, Math.round((absent / slots) * 100));
    return {
      attendanceRate,
      avgHours,
      shortDayRate,
      absenteeismRate,
      present,
      absent,
      slots,
    };
  };

  // ── Today's stats (denominator = totalEmployees, 1 day = 1 slot per employee) ──
  const todayUTC = istToday();
  const todayAttendance = await prisma.attendance.findMany({
    where: { date: todayUTC },
  });
  const todayStats = calcStats(todayAttendance, 1, totalEmployees);

  // ── Selected month records ──
  const monthRecords = await prisma.attendance.findMany({
    where: { date: { gte: startOfMonth, lt: endOfMonth } },
    include: { user: { include: { department: true } } },
  });

  // ── Previous month for vsLast deltas ──
  const prevStart = utcDate(
    startOfMonth.getUTCFullYear(),
    startOfMonth.getUTCMonth() - 1,
    1,
  );
  const prevEnd = new Date(startOfMonth);
  const prevWorkingDays = countWorkingDays(
    prevStart,
    new Date(prevEnd.getTime() - 1),
  );
  const prevRecords = await prisma.attendance.findMany({
    where: { date: { gte: prevStart, lt: prevEnd } },
  });
  const prevStats = calcStats(prevRecords, prevWorkingDays, totalEmployees);
  const currStats = calcStats(monthRecords, workingDaysInMonth, totalEmployees);
  const effectiveSlots = currStats.slots; // baseEmployeeCount * workingDaysInMonth
  const orgStats = {
    attendanceRate: {
      value: currStats.attendanceRate,
      vsLast: currStats.attendanceRate - prevStats.attendanceRate,
    },
    avgHours: {
      value: currStats.avgHours,
      vsLast: Number((currStats.avgHours - prevStats.avgHours).toFixed(2)),
    },
    shortDayRate: {
      value: currStats.shortDayRate,
      vsLast: currStats.shortDayRate - prevStats.shortDayRate,
    },
    absenteeismRate: {
      value: currStats.absenteeismRate,
      vsLast: currStats.absenteeismRate - prevStats.absenteeismRate,
    },
  };

  // ── Attendance distribution (for donut) ──
  // presentPct = full days only (≥9h), so slices are mutually exclusive
  const fullDayCount = monthRecords.filter(
    (r) =>
      r.status === "PRESENT" &&
      r.checkIn &&
      r.checkOut &&
      (r.workingHours ?? 0) >= 9,
  ).length;
  const shortDayCount = monthRecords.filter(
    (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) < 9,
  ).length;
  const absentCount = monthRecords.filter((r) => r.status === "ABSENT").length;

  const attendanceDistribution = {
    present: fullDayCount,
    shortDays: shortDayCount,
    absent: absentCount,
    presentPct:
      effectiveSlots === 0
        ? 0
        : Math.min(100, Math.round((fullDayCount / effectiveSlots) * 100)),
    shortDaysPct:
      effectiveSlots === 0
        ? 0
        : Math.min(100, Math.round((shortDayCount / effectiveSlots) * 100)),
    absentPct:
      effectiveSlots === 0
        ? 0
        : Math.min(100, Math.round((absentCount / effectiveSlots) * 100)),
    totalEmployees,
  };

  // ── Monthly trend (6 months rolling) ──
  // Each month: denominator = employees × working days that month
  const monthlyTrend = [];
  for (let i = 5; i >= 0; i--) {
    const mStart = utcDate(ist.getUTCFullYear(), ist.getUTCMonth() - i, 1);
    const mEnd = utcDate(ist.getUTCFullYear(), ist.getUTCMonth() - i + 1, 1);

    // For current month cap at today
    const isThisMonth =
      mStart.getUTCFullYear() === ist.getUTCFullYear() &&
      mStart.getUTCMonth() === ist.getUTCMonth();
    const mRangeEnd = isThisMonth ? istToday() : new Date(mEnd.getTime() - 1);

    const mWorkDays = countWorkingDays(mStart, mRangeEnd);
    const records = await prisma.attendance.findMany({
      where: { date: { gte: mStart, lt: mEnd } },
    });

    // Use distinct users in that month's records as denominator.
    // This prevents inflated 100% rates for early months when the company
    // had fewer employees than the current active headcount.
    const distinctUsers = new Set(records.map((r) => r.userId)).size;
    const effectiveEmployees =
      distinctUsers > 0 ? distinctUsers : totalEmployees;

    const s = calcStats(records, mWorkDays, effectiveEmployees);
    monthlyTrend.push({
      month: mStart.toLocaleString("default", {
        month: "short",
        timeZone: "UTC",
      }),
      attendanceRate: s.attendanceRate,
      shortDayRate: s.shortDayRate,
      absenteeismRate: s.absenteeismRate,
    });
  }

  // ── Department stats ──
  const departments = await prisma.department.findMany({
    include: { users: { where: { status: "ACTIVE" } } },
  });

  const departmentStats = await Promise.all(
    departments.map(async (dept) => {
      const deptRecords = monthRecords.filter(
        (r) => r.user?.departmentId === dept.id,
      );
      const deptEmployeeCount = dept.users.length;
      const deptSlots = deptEmployeeCount * workingDaysInMonth;
      const deptPresent = deptRecords.filter(
        (r) => r.status === "PRESENT",
      ).length;
      const deptShortDays = deptRecords.filter(
        (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) < 9,
      ).length;
      return {
        dept: dept.name,
        attendanceRate:
          deptSlots === 0
            ? 0
            : Math.min(100, Math.round((deptPresent / deptSlots) * 100)),
        shortDayRate:
          deptSlots === 0
            ? 0
            : Math.min(100, Math.round((deptShortDays / deptSlots) * 100)),
        headcount: deptEmployeeCount,
      };
    }),
  );

  // ── Top employees ──
  const activeUsers = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    include: { department: true },
  });

  const userMonthRecords = monthRecords.reduce<
    Record<string, typeof monthRecords>
  >((acc, r) => {
    if (!acc[r.userId]) acc[r.userId] = [];
    acc[r.userId].push(r);
    return acc;
  }, {});

  const employeeStats = activeUsers.map((u) => {
    const records = userMonthRecords[u.id] ?? [];
    const workDays = records.filter((r) => r.status === "PRESENT").length;
    const fullDays = records.filter(
      (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) >= 9,
    ).length;
    const absentDays = records.filter((r) => r.status === "ABSENT").length;
    const rate = workDays === 0 ? 0 : Math.round((fullDays / workDays) * 100);
    // Absenteeism rate = absent days ÷ total working days in the month
    const absenteeismRate =
      workingDaysInMonth === 0
        ? 0
        : Math.min(100, Math.round((absentDays / workingDaysInMonth) * 100));
    const nameParts = u.name.split(" ");
    const initials =
      nameParts.length >= 2
        ? `${nameParts[0][0]}${nameParts[nameParts.length - 1][0]}`.toUpperCase()
        : u.name.slice(0, 2).toUpperCase();
    return {
      name: u.name,
      dept: u.department?.name ?? "N/A",
      initials,
      fullDays,
      workDays,
      rate,
      absentDays,
      absenteeismRate,
    };
  });

  const topPunctual = [...employeeStats]
    .filter((e) => e.workDays > 0)
    .sort((a, b) => b.rate - a.rate || b.fullDays - a.fullDays)
    .slice(0, 5);

  const highestAbsenteeism = [...employeeStats]
    .filter((e) => e.absentDays > 0)
    .sort((a, b) => b.absentDays - a.absentDays)
    .slice(0, 5);

  // ── Rolling 28-day heatmap — always starts on a Monday ──
  const istNow = istToday();
  const todayDow = istNow.getUTCDay(); // 0=Sun, 1=Mon ... 6=Sat
  const daysToThisMonday = todayDow === 0 ? 6 : todayDow - 1;
  const thisWeekMonday = utcDate(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate() - daysToThisMonday,
  );
  const heatmapStart = utcDate(
    thisWeekMonday.getUTCFullYear(),
    thisWeekMonday.getUTCMonth(),
    thisWeekMonday.getUTCDate() - 21, // 3 weeks back
  );

  const dailyHeatmap: {
    date: string;
    rate: number;
    isWeekend: boolean;
    isHoliday: boolean;
  }[] = [];
  for (let i = 0; i < 28; i++) {
    const date = utcDate(
      heatmapStart.getUTCFullYear(),
      heatmapStart.getUTCMonth(),
      heatmapStart.getUTCDate() + i,
    );
    const day = date.getUTCDay();
    const weekend = day === 0 || day === 6;
    const dateStr = toDateStr(date);
    const holiday = !weekend && isHoliday(dateStr);
    const nonWorking = weekend || holiday;
    let rate = 0;
    if (!nonWorking) {
      const dayRecords = await prisma.attendance.findMany({
        where: { date, checkIn: { not: null } },
        select: { userId: true },
      });
      const distinctCheckedIn = new Set(dayRecords.map((r) => r.userId)).size;
      rate =
        totalEmployees === 0
          ? 0
          : Math.min(
              100,
              Math.round((distinctCheckedIn / totalEmployees) * 100),
            );
    }
    dailyHeatmap.push({
      date: dateStr,
      rate,
      isWeekend: weekend,
      isHoliday: holiday,
    });
  }

  return {
    todayStats,
    orgStats,
    monthlyTrend,
    attendanceDistribution,
    departmentStats,
    topPunctual,
    highestAbsenteeism,
    dailyHeatmap,
  };
};

// ================= EMPLOYEE ANALYTICS SERVICE =================

const resolveRange = (range: string) => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const toDate = istToday();
  let monthCount = 6;
  if (range === "1month") monthCount = 1;
  if (range === "3months") monthCount = 3;
  if (range === "6months") monthCount = 6;
  if (range === "1year") monthCount = 12;

  const monthList: { year: number; month: number; label: string }[] = [];
  for (let i = monthCount - 1; i >= 0; i--) {
    const d = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - i, 1),
    );
    monthList.push({
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      label: d.toLocaleString("en-IN", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }),
    });
  }

  const first = monthList[0];
  const fromDate = utcDate(first.year, first.month - 1, 1);
  return { fromDate, toDate, monthList };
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

export const getEmployeeAnalyticsService = async (
  userId: string,
  range: string,
) => {
  const { fromDate, toDate, monthList } = resolveRange(range);

  const allRecords = await prisma.attendance.findMany({
    where: { userId, date: { gte: fromDate, lte: toDate } },
    orderBy: { date: "asc" },
  });

  const employee = await prisma.user.findUnique({
    where: { id: userId },
    select: { createdAt: true },
  });

  const sinceJoined = employee?.createdAt
    ? new Date(employee.createdAt).toLocaleString("en-IN", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;

  // Use the earliest actual attendance record date as the effective start
  // This prevents empty months (no data) from diluting the attendance rate
  // e.g. if seed only has 4 months of data but user picks 12 months,
  // we should not count the 8 empty months as missed working days
  const effectiveStart =
    allRecords.length > 0
      ? new Date(allRecords[0].date) // allRecords is ordered by date asc
      : fromDate;
  const actualFromDate = effectiveStart > fromDate ? effectiveStart : fromDate;

  const workingDaysInRange = getWorkingDaysInRange(actualFromDate, toDate);
  const presentCount = allRecords.filter((r) => r.status === "PRESENT").length;
  const absentCount = allRecords.filter((r) => r.status === "ABSENT").length;
  const shortDayCount = allRecords.filter(
    (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) < 9, // approved requests excluded (no checkIn)
  ).length;

  // Only include records where hours are valid (between 0 and 24h)
  const recordsWithHours = allRecords.filter((r) => {
    if (r.status === "PRESENT" && !r.checkIn) return true; // approved request
    if (!r.checkIn || !r.checkOut) return false;
    const h =
      (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
      (1000 * 60 * 60);
    return h > 0 && h <= 24;
  });
  const avgDailyHours =
    recordsWithHours.length === 0
      ? 0
      : Number(
          (
            recordsWithHours.reduce((sum, r) => {
              if (r.status === "PRESENT" && !r.checkIn)
                return sum + (r.workingHours ?? 9);
              return (
                sum +
                (new Date(r.checkOut!).getTime() -
                  new Date(r.checkIn!).getTime()) /
                  (1000 * 60 * 60)
              );
            }, 0) / recordsWithHours.length
          ).toFixed(2),
        );

  const attendanceRate =
    workingDaysInRange.length === 0
      ? 0
      : Math.round((presentCount / workingDaysInRange.length) * 100);
  const earlyDepartures = shortDayCount;
  const fullDayCount = allRecords.filter(
    (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) >= 9,
  ).length;
  const hoursComplianceScore =
    presentCount === 0 ? 100 : Math.round((fullDayCount / presentCount) * 100);

  const periodLength = monthList.length;
  const prevFromDate = utcDate(
    fromDate.getUTCFullYear(),
    fromDate.getUTCMonth() - periodLength,
    1,
  );
  const prevToDate = utcDate(
    fromDate.getUTCFullYear(),
    fromDate.getUTCMonth(),
    0,
  );

  const prevRecords = await prisma.attendance.findMany({
    where: { userId, date: { gte: prevFromDate, lte: prevToDate } },
  });
  const prevPresent = prevRecords.filter((r) => r.status === "PRESENT").length;
  const prevWorkDays = countWorkingDays(prevFromDate, prevToDate);
  const prevAttRate =
    prevWorkDays === 0 ? 0 : Math.round((prevPresent / prevWorkDays) * 100);
  const prevFullDays = prevRecords.filter(
    (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) >= 9,
  ).length;
  const prevPunctScore =
    prevPresent === 0 ? 100 : Math.round((prevFullDays / prevPresent) * 100);
  const prevRecordsWithHours = prevRecords.filter((r) => {
    if (!r.checkIn || !r.checkOut) return false;
    const h =
      (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
      (1000 * 60 * 60);
    return h > 0 && h <= 24;
  });
  const prevAvgHours =
    prevRecordsWithHours.length === 0
      ? 0
      : Number(
          (
            prevRecordsWithHours.reduce(
              (sum, r) =>
                sum +
                (new Date(r.checkOut!).getTime() -
                  new Date(r.checkIn!).getTime()) /
                  (1000 * 60 * 60),
              0,
            ) / prevRecordsWithHours.length
          ).toFixed(2),
        );
  const prevEarlyDep = prevRecords.filter(
    (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) < 9,
  ).length;

  const summaryCards = {
    hoursComplianceScore: {
      value: hoursComplianceScore,
      vsLast: hoursComplianceScore - prevPunctScore,
    },
    avgDailyHours: {
      value: avgDailyHours,
      vsLast: Number((avgDailyHours - prevAvgHours).toFixed(2)),
    },
    attendanceRate: {
      value: attendanceRate,
      vsLast: attendanceRate - prevAttRate,
    },
    earlyDepartures: {
      value: earlyDepartures,
      vsLast: earlyDepartures - prevEarlyDep,
    },
  };

  const monthlyHoursTrend = monthList.map((m) => {
    const mStart = utcDate(m.year, m.month - 1, 1);
    const mEnd = utcDate(m.year, m.month, 0);
    const mRecords = allRecords.filter((r) => {
      const d = toDateStr(new Date(r.date));
      return d >= toDateStr(mStart) && d <= toDateStr(mEnd);
    });
    const totalHours = mRecords.reduce((sum, r) => {
      if (r.checkIn && r.checkOut) {
        return (
          sum +
          (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
            (1000 * 60 * 60)
        );
      }
      // Approved request — no checkIn/checkOut but credited hours
      if (r.status === "PRESENT" && !r.checkIn) {
        return sum + (r.workingHours ?? 9);
      }
      return sum;
    }, 0);
    const workDays = countWorkingDays(mStart, mEnd);
    return {
      month: m.label,
      totalHours: Number(totalHours.toFixed(1)),
      workDays,
      hasData: mRecords.length > 0,
    };
  });

  const attendanceBreakdown = {
    present: presentCount,
    absent: absentCount,
    shortDays: shortDayCount,
    percentage: attendanceRate,
    label:
      monthList.length === 1
        ? "1 MONTH BREAKDOWN"
        : `${monthList.length} MONTHS BREAKDOWN`,
  };

  const latestMonth = monthList[monthList.length - 1];
  const latestStart = utcDate(latestMonth.year, latestMonth.month - 1, 1);
  const latestEnd = utcDate(latestMonth.year, latestMonth.month, 0);
  const latestRecords = allRecords.filter((r) => {
    const d = toDateStr(new Date(r.date));
    return d >= toDateStr(latestStart) && d <= toDateStr(latestEnd);
  });

  const dailyLoginEntries = latestRecords
    .filter((r) => r.checkIn)
    .map((r) => {
      const checkInDate = new Date(r.checkIn!);
      const utcMinutes =
        checkInDate.getUTCHours() * 60 + checkInDate.getUTCMinutes();
      const istMinutes = (utcMinutes + 330) % (24 * 60);
      let workingHours = 0;
      if (r.checkIn && r.checkOut) {
        workingHours = Number(
          (
            (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
            (1000 * 60 * 60)
          ).toFixed(2),
        );
      }
      const hoursDeficit = Number(Math.max(0, 9 - workingHours).toFixed(2));
      return {
        date: toDateStr(new Date(r.date)),
        day: new Date(r.date).toLocaleString("en-IN", {
          day: "2-digit",
          timeZone: "UTC",
        }),
        checkIn: formatTime(r.checkIn),
        checkOut: formatTime(r.checkOut),
        istMinutes,
        workingHours,
        hoursDeficit,
        metDailyTarget: workingHours >= 9,
        status: r.status,
      };
    });

  const dailyLoginTime = {
    month: latestMonth.label,
    entries: dailyLoginEntries,
  };

  const allTimeRecords = await prisma.attendance.findMany({
    where: { userId },
    orderBy: { date: "desc" },
  });
  const allTimeMap = new Map(
    allTimeRecords.map((r) => [toDateStr(new Date(r.date)), r]),
  );

  const todayIST = istToday();
  let currentStreak = 0,
    bestStreak = 0,
    tempStreak = 0;
  const todayDateStr = toDateStr(todayIST);
  const todayRec = allTimeMap.get(todayDateStr);
  const startFromToday = todayRec?.status === "PRESENT";
  const streakCursor = new Date(todayIST);
  if (!startFromToday) streakCursor.setUTCDate(streakCursor.getUTCDate() - 1);

  for (let i = 0; i < 365; i++) {
    const day = streakCursor.getUTCDay();
    const dateStr = toDateStr(streakCursor);
    // Skip weekends AND holidays — they don't break the streak
    if (day === 0 || day === 6 || isHoliday(dateStr)) {
      streakCursor.setUTCDate(streakCursor.getUTCDate() - 1);
      continue;
    }
    const rec = allTimeMap.get(dateStr);
    if (rec && rec.status === "PRESENT") {
      currentStreak++;
    } else {
      break;
    }
    streakCursor.setUTCDate(streakCursor.getUTCDate() - 1);
  }

  const sortedAsc = [...allTimeRecords].reverse();
  for (const rec of sortedAsc) {
    const day = new Date(rec.date).getUTCDay();
    const dateStr = toDateStr(new Date(rec.date));
    // Skip weekends AND holidays in best streak calculation
    if (day === 0 || day === 6 || isHoliday(dateStr)) continue;
    if (rec.status === "PRESENT") {
      tempStreak++;
      if (tempStreak > bestStreak) bestStreak = tempStreak;
    } else {
      tempStreak = 0;
    }
  }

  const totalPresentAllTime = allTimeRecords.filter(
    (r) => r.status === "PRESENT",
  ).length;
  const streakAndMilestones = {
    currentStreak,
    bestStreak,
    totalPresent: totalPresentAllTime,
    sinceJoined,
  };

  return {
    range,
    summaryCards,
    monthlyHoursTrend,
    attendanceBreakdown,
    dailyLoginTime,
    streakAndMilestones,
  };
};

// ================= SHORT DAY SERVICE =================
// GET /api/admin/short-days?date=&department=&search=&range=

export const getShortDaysService = async (query: Record<string, string>) => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const todayStr = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`;

  const dateParam = (query.date as string) || todayStr;
  const department = (query.department as string) || "";
  const search = (query.search as string) || "";

  // Parse date
  const targetDate = new Date(`${dateParam}T00:00:00Z`);

  // Fetch short day records for the date
  const records = await prisma.attendance.findMany({
    where: {
      date: targetDate,
      checkIn: { not: null },
      checkOut: { not: null },
      workingHours: { lt: 9 },
    },
    include: {
      user: {
        include: { department: true },
      },
    },
  });

  // Apply department and search filters
  const filtered = records.filter((r) => {
    if (!r.user) return false;
    if (department && r.user.department?.name !== department) return false;
    if (search) {
      const s = search.toLowerCase();
      if (
        !r.user.name.toLowerCase().includes(s) &&
        !r.user.employeeId.toLowerCase().includes(s)
      )
        return false;
    }
    return true;
  });

  // Build employee short day rows
  const employees = filtered.map((r) => {
    const hours = r.workingHours ?? 0;
    const deficit = Number((9 - hours).toFixed(2));
    const severity =
      hours >= 8 ? "SLIGHTLY" : hours >= 6 ? "MODERATELY" : "SEVERELY";

    return {
      id: r.user.id,
      name: r.user.name,
      employeeId: r.user.employeeId,
      department: r.user.department?.name ?? "N/A",
      location: r.user.location ?? null,
      checkIn: r.checkIn
        ? new Date(r.checkIn).toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
            timeZone: "Asia/Kolkata",
          })
        : null,
      checkOut: r.checkOut
        ? new Date(r.checkOut).toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
            timeZone: "Asia/Kolkata",
          })
        : null,
      hoursWorked: Number(hours.toFixed(2)),
      hoursShort: deficit,
      severity,
    };
  });

  // Sort by most short first
  employees.sort((a, b) => b.hoursShort - a.hoursShort);

  // Summary
  const totalShort = employees.length;
  const avgHoursWorked =
    totalShort === 0
      ? 0
      : Number(
          (
            employees.reduce((s, e) => s + e.hoursWorked, 0) / totalShort
          ).toFixed(2),
        );
  const severely = employees.filter((e) => e.severity === "SEVERELY").length;
  const moderately = employees.filter(
    (e) => e.severity === "MODERATELY",
  ).length;
  const slightly = employees.filter((e) => e.severity === "SLIGHTLY").length;

  // 30-day trend: how many short days per day for the last 30 working days
  const trendDays: { date: string; count: number }[] = [];
  for (let i = 29; i >= 0; i--) {
    // Build a pure date (no time) by using IST year/month/day only
    const dStr = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`;
    const dDate = new Date(`${dStr}T00:00:00Z`);
    dDate.setUTCDate(dDate.getUTCDate() - i);
    const day = dDate.getUTCDay();
    const dStrFinal = `${dDate.getUTCFullYear()}-${String(dDate.getUTCMonth() + 1).padStart(2, "0")}-${String(dDate.getUTCDate()).padStart(2, "0")}`;
    if (day === 0 || day === 6 || isHoliday(dStrFinal)) continue; // skip weekends & holidays
    const cnt = await prisma.attendance.count({
      where: {
        date: dDate,
        checkIn: { not: null },
        checkOut: { not: null },
        workingHours: { lt: 9 },
      },
    });
    trendDays.push({ date: dStrFinal, count: cnt });
  }

  // Repeat offenders: employees with most short days in last 30 days
  const thirtyDaysAgo = new Date(ist);
  thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 30);

  const last30Records = await prisma.attendance.findMany({
    where: {
      date: { gte: thirtyDaysAgo },
      checkIn: { not: null },
      checkOut: { not: null },
      workingHours: { lt: 9 },
    },
    include: { user: { include: { department: true } } },
  });

  const offenderMap: Record<
    string,
    { id: string; name: string; dept: string; employeeId: string; location: string | null; count: number }
  > = {};
  last30Records.forEach((r) => {
    if (!r.user) return;
    if (!offenderMap[r.userId]) {
      offenderMap[r.userId] = {
        id: r.user.id,
        name: r.user.name,
        dept: r.user.department?.name ?? "N/A",
        employeeId: r.user.employeeId,
        location: r.user.location ?? null,
        count: 0,
      };
    }
    offenderMap[r.userId].count++;
  });

  const repeatOffenders = Object.values(offenderMap)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    date: dateParam,
    summary: {
      totalShort,
      avgHoursWorked,
      severely,
      moderately,
      slightly,
    },
    employees,
    trendDays,
    repeatOffenders,
  };
};

// ================= WEEKLY PULSE SERVICE =================
// GET /api/admin/weekly-pulse

export const getWeeklyPulseService = async (month?: string) => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const todayUTC = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );

  // ── Selected month range for monthly summary ──
  const monthStart = month
    ? new Date(`${month}-01T00:00:00Z`)
    : utcDate(ist.getUTCFullYear(), ist.getUTCMonth(), 1);
  const monthEnd = new Date(monthStart);
  monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
  const isCurrentMonth =
    monthStart.getUTCFullYear() === ist.getUTCFullYear() &&
    monthStart.getUTCMonth() === ist.getUTCMonth();
  const rangeEnd = isCurrentMonth ? todayUTC : new Date(monthEnd.getTime() - 1);

  const totalEmployees = await prisma.user.count({
    where: { status: "ACTIVE" },
  });

  // Build last 5 working days (Mon–Fri, non-holiday) ending today (inclusive)
  const last5: Date[] = [];
  let cursor = new Date(todayUTC);
  while (last5.length < 5) {
    const dow = cursor.getUTCDay(); // 0=Sun, 6=Sat
    const dateStr = cursor.toISOString().split("T")[0];
    if (dow !== 0 && dow !== 6 && !isHoliday(dateStr)) {
      last5.unshift(new Date(cursor)); // prepend so oldest is first
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  const days = [];
  for (let i = 0; i < last5.length; i++) {
    const d = last5[i];
    const dateStr = d.toISOString().split("T")[0];
    const isToday = d.getTime() === todayUTC.getTime();
    const daysAgo = Math.round(
      (todayUTC.getTime() - d.getTime()) / (1000 * 60 * 60 * 24),
    );

    // Label: Today / Yesterday / Mon, Tue etc
    let label: string;
    if (isToday) label = "Today";
    else if (daysAgo === 1) label = "Yesterday";
    else {
      label = d.toLocaleDateString("en-US", {
        weekday: "short",
        timeZone: "UTC",
      });
    }

    const records = await prisma.attendance.findMany({ where: { date: d } });
    const present = records.filter((r) => r.status === "PRESENT").length;
    const absent = records.filter((r) => r.status === "ABSENT").length;
    const shortDay = records.filter(
      (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) < 9,
    ).length;

    days.push({
      day: label,
      date: dateStr,
      present,
      absent,
      shortDay,
      isFuture: false,
      isHoliday: false,
      attendanceRate:
        totalEmployees > 0
          ? Math.round((present / totalEmployees) * 100)
          : null,
    });
  }

  // Monthly summary: selected month stats
  const prevMonthStart = new Date(
    Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() - 1, 1),
  );
  const prevMonthEnd = new Date(monthStart);

  const monthRecords = await prisma.attendance.findMany({
    where: { date: { gte: monthStart, lte: rangeEnd } },
  });
  const prevMonthRecords = await prisma.attendance.findMany({
    where: { date: { gte: prevMonthStart, lt: prevMonthEnd } },
  });

  const workingDaysThisMonth = countWorkingDays(monthStart, rangeEnd);
  const workingDaysLastMonth = countWorkingDays(
    prevMonthStart,
    new Date(prevMonthEnd.getTime() - 1),
  );

  const slots = totalEmployees * workingDaysThisMonth;
  const prevSlots = totalEmployees * workingDaysLastMonth;

  const thisPresent = monthRecords.filter((r) => r.status === "PRESENT").length;
  const thisShort = monthRecords.filter(
    (r) => r.checkIn && r.checkOut && (r.workingHours ?? 0) < 9,
  ).length;
  // Days where org attendance dropped below 80%
  const lowAttendanceDays = await (async () => {
    let count = 0;
    const cur = new Date(monthStart);
    while (cur <= rangeEnd) {
      if (!isNonWorking(cur)) {
        const dayRecords = await prisma.attendance.findMany({
          where: { date: new Date(cur) },
        });
        const dayPresent = dayRecords.filter(
          (r) => r.status === "PRESENT",
        ).length;
        const rate =
          totalEmployees > 0 ? (dayPresent / totalEmployees) * 100 : 100;
        if (rate < 80) count++;
      }
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return count;
  })();

  const prevPresent = prevMonthRecords.filter(
    (r) => r.status === "PRESENT",
  ).length;
  const thisRate = slots > 0 ? Math.round((thisPresent / slots) * 100) : 0;
  const prevRate =
    prevSlots > 0 ? Math.round((prevPresent / prevSlots) * 100) : 0;

  // Struggling employees: selected month only, excluding weekends + holidays
  const monthRecordsAll = await prisma.attendance.findMany({
    where: { date: { gte: monthStart, lt: monthEnd } },
    include: { user: { include: { department: true } } },
  });

  const activeUsers = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    include: { department: true },
  });

  // 3-month window for trend/risk (kept for context, not for S/A counts)
  const threeMonthsAgo = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 2, 1),
  );
  const allRecent = await prisma.attendance.findMany({
    where: { date: { gte: threeMonthsAgo } },
    include: { user: true },
  });

  const strugglingList = activeUsers
    .map((u) => {
      // ── Selected-month records only (no weekends, no holidays) ──
      const monthUserRecords = monthRecordsAll.filter((r) => {
        if (r.userId !== u.id) return false;
        const dateStr = toDateStr(new Date(r.date));
        const dow = new Date(r.date).getUTCDay();
        if (dow === 0 || dow === 6) return false; // skip weekends
        if (isHoliday(dateStr)) return false; // skip holidays
        return true;
      });

      // Absent days in selected month (working days only)
      const totalAbsent = monthUserRecords.filter(
        (r) => r.status === "ABSENT",
      ).length;

      // Short days in selected month — only PRESENT days where hours < 9
      // (absent days are excluded since they have no checkIn/checkOut)
      const shortDayRecords = monthUserRecords.filter(
        (r) =>
          r.status !== "ABSENT" &&
          r.checkIn &&
          r.checkOut &&
          (r.workingHours ?? 0) < 9,
      );
      const totalShortDays = shortDayRecords.length;
      const totalHoursShort = Number(
        shortDayRecords
          .reduce((sum, r) => sum + Math.max(0, 9 - (r.workingHours ?? 0)), 0)
          .toFixed(2),
      );

      // 3-month trend for risk assessment (per-month absent counts)
      const recentUserRecords = allRecent.filter((r) => r.userId === u.id);
      const monthlyAbsent: number[] = [];
      for (let m = 2; m >= 0; m--) {
        const mStart = new Date(
          Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - m, 1),
        );
        const mEnd = new Date(
          Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - m + 1, 1),
        );
        const mAbsent = recentUserRecords.filter((r) => {
          const d = new Date(r.date);
          const dateStr = toDateStr(d);
          const dow = d.getUTCDay();
          return (
            d >= mStart &&
            d < mEnd &&
            r.status === "ABSENT" &&
            dow !== 0 &&
            dow !== 6 &&
            !isHoliday(dateStr)
          );
        }).length;
        monthlyAbsent.push(mAbsent);
      }

      const totalAbsent3m = monthlyAbsent.reduce((a, b) => a + b, 0);
      const trend =
        monthlyAbsent[2] > monthlyAbsent[0]
          ? "WORSENING"
          : monthlyAbsent[2] < monthlyAbsent[0]
            ? "IMPROVING"
            : "STABLE";
      const risk =
        totalAbsent3m >= 6 ? "HIGH" : totalAbsent3m >= 3 ? "MEDIUM" : "LOW";

      const workDays = countWorkingDays(threeMonthsAgo, todayUTC);
      const absenteeismRate =
        workDays > 0 ? Math.round((totalAbsent3m / workDays) * 100) : 0;

      return {
        id: u.id,
        name: u.name,
        employeeId: u.employeeId,
        department: u.department?.name ?? "N/A",
        location: u.location ?? null,
        monthlyAbsent,
        totalAbsent,
        totalShortDays,
        totalHoursShort,
        absenteeismRate,
        trend,
        risk,
      };
    })
    .filter((e) => e.totalAbsent > 0 || e.totalShortDays > 0)
    .sort((a, b) => {
      const riskOrder: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      return (
        riskOrder[a.risk] - riskOrder[b.risk] || b.totalAbsent - a.totalAbsent
      );
    })
    .slice(0, 20);

  return {
    weeklyPulse: days,
    monthlySummary: {
      attendanceRate: thisRate,
      vsLastMonth: thisRate - prevRate,
      totalShortDays: thisShort,
      lowAttendanceDays,
      workingDaysElapsed: workingDaysThisMonth,
    },
    strugglingEmployees: strugglingList,
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/daily-detail?date=YYYY-MM-DD&status=&department=&location=&search=
// Returns all employees with their attendance status for a specific date
// ─────────────────────────────────────────────────────────────────────────────
export const getDailyDetailService = async (params: {
  date: string;
  status?: string;
  department?: string;
  location?: string;
  search?: string;
}) => {
  const { date, status, department, location, search } = params;

  // Parse date → UTC midnight
  const [y, m, d] = date.split("-").map(Number);
  const dateUTC = new Date(Date.UTC(y, m - 1, d));
  const dateEnd = new Date(dateUTC.getTime() + 24 * 60 * 60 * 1000 - 1);

  // Fetch all active employees with optional filters
  const employees = await prisma.user.findMany({
    where: {
      status: "ACTIVE",
      ...(department ? { department: { name: department } } : {}),
      ...(location ? { location: location as any } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { employeeId: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: { department: true },
    orderBy: [{ department: { name: "asc" } }, { name: "asc" }],
  });

  // Fetch attendance records for that date
  const records = await prisma.attendance.findMany({
    where: { date: { gte: dateUTC, lte: dateEnd } },
  });
  const recordMap = new Map(records.map((r) => [r.userId, r]));

  // Build result rows
  const rows = employees.map((emp) => {
    const rec = recordMap.get(emp.id);
    let empStatus = "NOT_CHECKED_IN";
    let checkIn: string | null = null;
    let checkOut: string | null = null;
    let workingHours: number | null = null;

    if (rec) {
      if (rec.checkIn && rec.checkOut) {
        empStatus = rec.status;
        workingHours = rec.workingHours;
      } else if (rec.checkIn && !rec.checkOut) {
        empStatus = "WORKING";
      } else if (rec.status === "ABSENT") {
        empStatus = "ABSENT";
      }
      if (rec.checkIn) {
        checkIn = rec.checkIn.toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
          timeZone: "Asia/Kolkata",
        });
      }
      if (rec.checkOut) {
        checkOut = rec.checkOut.toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
          timeZone: "Asia/Kolkata",
        });
      }
    }

    return {
      id: emp.id,
      employeeId: emp.employeeId,
      name: emp.name,
      department: emp.department?.name ?? "—",
      location: emp.location,
      designation: (emp as any).designation ?? "—",
      status: empStatus,
      checkIn,
      checkOut,
      workingHours,
      isShortDay:
        empStatus === "PRESENT" && workingHours !== null && workingHours < 9,
    };
  });

  // Filter by status after computing
  const filtered =
    status && status !== "ALL"
      ? rows.filter((r) => {
          if (status === "SHORT_DAY") return r.isShortDay;
          if (status === "PRESENT")
            return r.status === "PRESENT" && !r.isShortDay;
          return r.status === status;
        })
      : rows;

  // Summary counts
  const total = rows.length;
  const present = rows.filter(
    (r) => r.status === "PRESENT" && !r.isShortDay,
  ).length;
  const absent = rows.filter((r) => r.status === "ABSENT").length;
  const shortDay = rows.filter((r) => r.isShortDay).length;
  const working = rows.filter((r) => r.status === "WORKING").length;
  const notCheckedIn = rows.filter((r) => r.status === "NOT_CHECKED_IN").length;

  // Get unique departments for filter
  const departments = [
    ...new Set(employees.map((e) => e.department?.name).filter(Boolean)),
  ].sort();

  return {
    date,
    summary: { total, present, absent, shortDay, working, notCheckedIn },
    employees: filtered,
    departments,
  };
};

// ================= WEEKLY HOURS HEALTH SERVICE =================

export interface WeeklyHoursEmployee {
  id: string;
  employeeId: string;
  name: string;
  department: string;
  location: string;
  hoursWorked: number;
  hoursTarget: number; // per-employee: (workingDays - holidays - absentDays) × 9
  hoursShort: number;
  percentComplete: number;
  bucket: "ON_TRACK" | "FALLING_BEHIND" | "CRITICAL" | "PENDING";
  todayStatus: "CHECKED_IN" | "NOT_CHECKED_IN" | "COMPLETED" | "NA"; // NA = last week / not a workday
}

export interface WeeklyHoursHealthData {
  weekStart: string;
  weekEnd: string;
  hoursTarget: number;
  isCurrentWeek: boolean;
  summary: {
    total: number;
    onTrack: number;
    fallingBehind: number;
    critical: number;
    pending: number; // not yet checked in today (current week only)
    avgPercent: number;
  };
  employees: WeeklyHoursEmployee[]; // FALLING_BEHIND + CRITICAL + PENDING, sorted % asc
  departments: string[];
}

export const getWeeklyHoursHealthService = async (query: {
  department?: string;
  location?: string;
  week?: "current" | "last"; // kept for backward compat
  weekOffset?: number; // 0 = current, -1 = last, -2 = 2 weeks ago, etc.
}): Promise<WeeklyHoursHealthData> => {
  const DAILY_TARGET = 9;

  const today = istToday();
  const todayUTCDay = today.getUTCDay(); // 0=Sun … 6=Sat
  const daysFromMonday = todayUTCDay === 0 ? 6 : todayUTCDay - 1;

  // Monday of current week
  const thisWeekMonday = utcDate(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate() - daysFromMonday,
  );

  // Resolve offset: weekOffset takes priority over week string
  let offset: number;
  if (query.weekOffset !== undefined) {
    offset = query.weekOffset; // 0 = current, -1 = last, -2 = 2 ago, etc.
  } else {
    const isMondayOrWeekend =
      todayUTCDay === 1 || todayUTCDay === 0 || todayUTCDay === 6;
    const resolvedWeek = query.week ?? (isMondayOrWeekend ? "last" : "current");
    offset = resolvedWeek === "current" ? 0 : -1;
  }

  let weekStart: Date;
  let weekEnd: Date;
  let isCurrentWeek: boolean;

  if (offset === 0) {
    // Current week Mon–today
    weekStart = thisWeekMonday;
    weekEnd = today;
    isCurrentWeek = true;
  } else {
    // Past week: Mon–Fri fully closed
    weekStart = utcDate(
      thisWeekMonday.getUTCFullYear(),
      thisWeekMonday.getUTCMonth(),
      thisWeekMonday.getUTCDate() + offset * 7,
    );
    weekEnd = utcDate(
      weekStart.getUTCFullYear(),
      weekStart.getUTCMonth(),
      weekStart.getUTCDate() + 4, // Friday
    );
    isCurrentWeek = false;
  }

  const todayStr = toDateStr(today);

  // Pre-compute: how many Mon–Fri working days are in the week range (holidays NOT subtracted yet)
  // and how many of those days are public holidays
  let totalWeekdaysInRange = 0;
  let holidayDaysInRange = 0;
  {
    const cursor = new Date(weekStart);
    while (cursor <= weekEnd) {
      const dow = cursor.getUTCDay();
      const dStr = toDateStr(cursor);
      if (dow >= 1 && dow <= 5) {
        totalWeekdaysInRange++;
        if (isHoliday(dStr)) holidayDaysInRange++;
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  // All active employees
  const employees = await prisma.user.findMany({
    where: {
      status: "ACTIVE",
      ...(query.department ? { department: { name: query.department } } : {}),
      ...(query.location ? { location: query.location as any } : {}),
    },
    include: { department: true },
  });

  // All attendance records for the resolved week range
  const allRecords = await prisma.attendance.findMany({
    where: {
      userId: { in: employees.map((e) => e.id) },
      date: { gte: weekStart, lte: weekEnd },
    },
  });

  // Group records by userId
  const recordsByUser = new Map<string, typeof allRecords>();
  for (const r of allRecords) {
    if (!recordsByUser.has(r.userId)) recordsByUser.set(r.userId, []);
    recordsByUser.get(r.userId)!.push(r);
  }

  const rows: WeeklyHoursEmployee[] = [];

  for (const emp of employees) {
    const recs = recordsByUser.get(emp.id) ?? [];

    let hoursWorked = 0;

    for (const r of recs) {
      const rDateStr = toDateStr(new Date(r.date));
      const rDate = new Date(r.date);

      // Skip weekends and holidays
      if (isUTCWeekend(rDate) || isHoliday(rDateStr)) continue;

      // Skip absent days
      if (r.status === "ABSENT") continue;

      if (isCurrentWeek && rDateStr === todayStr) {
        // Live today logic only for current week
        if (r.checkIn && r.checkOut) {
          hoursWorked +=
            (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
            (1000 * 60 * 60);
        } else if (r.checkIn && !r.checkOut) {
          const diff = new Date().getTime() - new Date(r.checkIn).getTime();
          if (diff > 0) hoursWorked += diff / (1000 * 60 * 60);
        } else if (r.status === "PRESENT" && !r.checkIn) {
          hoursWorked += r.workingHours ?? 9;
        }
      } else {
        // Past / last-week days: use stored workingHours
        if (r.workingHours != null) {
          hoursWorked += r.workingHours;
        } else if (r.checkIn && r.checkOut) {
          hoursWorked +=
            (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
            (1000 * 60 * 60);
        }
      }
    }

    hoursWorked = Number(hoursWorked.toFixed(2));

    // Per-employee target: subtract absent days AND (Fix 1) today if not yet checked in/out
    const empAbsentDays = recs.filter((r) => {
      const rDate = new Date(r.date);
      const dow = rDate.getUTCDay();
      const dStr = toDateStr(rDate);
      return r.status === "ABSENT" && dow >= 1 && dow <= 5 && !isHoliday(dStr);
    }).length;

    // Fix 2: Determine today's check-in status for this employee (current week only)
    let todayStatus: WeeklyHoursEmployee["todayStatus"] = "NA";
    let excludeTodayFromTarget = false;

    if (isCurrentWeek && !isHoliday(todayStr)) {
      const todayRec = recs.find(
        (r) => toDateStr(new Date(r.date)) === todayStr,
      );
      if (!todayRec || (todayRec.status !== "ABSENT" && !todayRec.checkIn)) {
        // No record at all, or record exists but hasn't checked in yet
        todayStatus = "NOT_CHECKED_IN";
        // Fix 1: Don't count today in target — they haven't had a chance to work yet
        excludeTodayFromTarget = true;
      } else if (todayRec.checkIn && !todayRec.checkOut) {
        todayStatus = "CHECKED_IN"; // actively working right now
      } else if (todayRec.checkIn && todayRec.checkOut) {
        todayStatus = "COMPLETED"; // done for the day
      } else if (todayRec.status === "ABSENT") {
        todayStatus = "NA"; // confirmed absent — counts normally in empAbsentDays
      }
    }

    // Fix 1: If employee hasn't checked in today, remove today from the working day count
    const todayIsWeekday = (() => {
      const d = new Date(todayStr);
      const dow = d.getUTCDay();
      return dow >= 1 && dow <= 5 && !isHoliday(todayStr);
    })();
    const todayExclusionDays =
      isCurrentWeek && excludeTodayFromTarget && todayIsWeekday ? 1 : 0;

    const effectiveWorkingDays = Math.max(
      0,
      totalWeekdaysInRange -
        holidayDaysInRange -
        empAbsentDays -
        todayExclusionDays,
    );
    const empTarget = effectiveWorkingDays * DAILY_TARGET;

    const hoursShort = Number(Math.max(0, empTarget - hoursWorked).toFixed(2));
    const percentComplete =
      empTarget === 0
        ? 100
        : Math.min(100, Math.round((hoursWorked / empTarget) * 100));

    // Fix 2: PENDING bucket for employees with no check-in today
    const bucket: WeeklyHoursEmployee["bucket"] =
      todayStatus === "NOT_CHECKED_IN"
        ? "PENDING"
        : percentComplete >= 100
          ? "ON_TRACK"
          : percentComplete >= 50
            ? "FALLING_BEHIND"
            : "CRITICAL";

    rows.push({
      id: emp.id,
      employeeId: emp.employeeId,
      name: emp.name,
      department: emp.department.name,
      location: emp.location,
      hoursWorked,
      hoursTarget: empTarget,
      hoursShort,
      percentComplete,
      bucket,
      todayStatus,
    });
  }

  const total = rows.length;
  const onTrack = rows.filter((r) => r.bucket === "ON_TRACK").length;
  const fallingBehind = rows.filter(
    (r) => r.bucket === "FALLING_BEHIND",
  ).length;
  const critical = rows.filter((r) => r.bucket === "CRITICAL").length;
  const pending = rows.filter((r) => r.bucket === "PENDING").length;

  // Exclude PENDING from avg percent — they haven't started yet, skews the number
  const trackedRows = rows.filter((r) => r.bucket !== "PENDING");
  const avgPercent =
    trackedRows.length === 0
      ? 0
      : Math.round(
          trackedRows.reduce((s, r) => s + r.percentComplete, 0) /
            trackedRows.length,
        );

  // Show CRITICAL first, then FALLING_BEHIND, then PENDING — ON_TRACK excluded
  const filtered = rows
    .filter((r) => r.bucket !== "ON_TRACK")
    .sort((a, b) => {
      const order = { CRITICAL: 0, FALLING_BEHIND: 1, PENDING: 2, ON_TRACK: 3 };
      const bucketDiff = order[a.bucket] - order[b.bucket];
      if (bucketDiff !== 0) return bucketDiff;
      return a.percentComplete - b.percentComplete; // within same bucket, worst first
    });

  const departments = [
    ...new Set(employees.map((e) => e.department.name)),
  ].sort() as string[];

  return {
    weekStart: toDateStr(weekStart),
    weekEnd: toDateStr(weekEnd),
    hoursTarget:
      Math.max(0, totalWeekdaysInRange - holidayDaysInRange) * DAILY_TARGET, // max possible this week
    isCurrentWeek,
    summary: { total, onTrack, fallingBehind, critical, pending, avgPercent },
    employees: filtered,
    departments,
  };
};