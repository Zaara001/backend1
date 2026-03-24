import { prisma } from "../config/prisma.js";
import { eachDayOfInterval, startOfMonth, endOfMonth } from "date-fns";
import { generateExcel } from "../utils/exports/excel.js";
import { generatePDF } from "../utils/exports/pdf.js";
import { isHoliday } from "../config/holidays.js";

// ── Helpers ──

const utcDate = (year: number, month: number, day: number): Date =>
  new Date(Date.UTC(year, month, day, 0, 0, 0, 0));

// Returns today's date in IST (UTC+5:30) as a UTC midnight Date object
const istToday = (): Date => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return utcDate(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
};

const toDateStr = (d: Date): string => d.toISOString().split("T")[0];

const formatTime = (date: Date | null): string | null => {
  if (!date) return null;
  return new Date(date).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
};

// Calculate hours deficit below 9h target (null if target met or no checkout)
const calcHoursDeficit = (
  checkIn: Date | null,
  checkOut: Date | null,
): number | null => {
  if (!checkIn || !checkOut) return null;
  const hours =
    (new Date(checkOut).getTime() - new Date(checkIn).getTime()) /
    (1000 * 60 * 60);
  return hours >= 9 ? null : Number((9 - hours).toFixed(2));
};

// ── Main Service ──

export const getAttendanceCalendarService = async (
  userId: string,
  month: number, // 1-12
  year: number,
) => {
  const now = new Date();

  // month param is 1-based, Date.UTC is 0-based
  const monthIndex = month - 1;
  const monthStart = utcDate(year, monthIndex, 1);
  const monthEnd = utcDate(year, monthIndex + 1, 0); // last day of month

  // ── Fetch all attendance records for the requested month ──
  const records = await prisma.attendance.findMany({
    where: {
      userId,
      date: { gte: monthStart, lte: monthEnd },
    },
  });

  // Map by date string for quick lookup
  const recordMap = new Map(
    records.map((r) => [toDateStr(new Date(r.date)), r]),
  );

  // ── Build calendar — all days of the month (UTC-safe) ──
  const allDays: Date[] = [];
  const dayCursor = new Date(monthStart);
  while (dayCursor <= monthEnd) {
    allDays.push(new Date(dayCursor));
    dayCursor.setUTCDate(dayCursor.getUTCDate() + 1);
  }

  const todayStr = toDateStr(istToday());

  const calendar = allDays.map((day) => {
    const dateStr = toDateStr(day);
    const record = recordMap.get(dateStr);
    const utcDay = day.getUTCDay(); // 0=Sun, 6=Sat
    const isWeekend = utcDay === 0 || utcDay === 6;
    const isToday = dateStr === todayStr;
    const isFuture = dateStr > todayStr;

    return {
      date: dateStr,
      day: day.getUTCDate(),
      isWeekend,
      isToday,
      isFuture,
      status: record?.status ?? null, // PRESENT | ABSENT | UNCONFIRMED | null
      checkIn: formatTime(record?.checkIn ?? null),
      checkOut: formatTime(record?.checkOut ?? null),
      workingHours:
        record?.checkIn && record?.checkOut
          ? Number(
              (
                (new Date(record.checkOut).getTime() -
                  new Date(record.checkIn).getTime()) /
                (1000 * 60 * 60)
              ).toFixed(2),
            )
          : null,
    };
  });

  // ── Today panel ──
  const todayRecord = recordMap.get(todayStr);
  let hoursToday = 0;
  let todayStatus = todayRecord?.status ?? "NOT_CHECKED_IN";
  let isOngoing = false;

  if (todayRecord?.checkIn && todayRecord?.checkOut) {
    hoursToday = Number(
      (
        (new Date(todayRecord.checkOut).getTime() -
          new Date(todayRecord.checkIn).getTime()) /
        (1000 * 60 * 60)
      ).toFixed(2),
    );
  } else if (todayRecord?.checkIn && !todayRecord?.checkOut) {
    const diffMs = now.getTime() - new Date(todayRecord.checkIn).getTime();
    hoursToday =
      diffMs > 0 ? Number((diffMs / (1000 * 60 * 60)).toFixed(2)) : 0;
    todayStatus = "WORKING";
    isOngoing = true;
  }

  const hoursDeficitToday = calcHoursDeficit(
    todayRecord?.checkIn ?? null,
    todayRecord?.checkOut ?? null,
  );

  const todayPanel = {
    date: todayStr,
    status: todayStatus,
    checkIn: formatTime(todayRecord?.checkIn ?? null),
    checkOut: formatTime(todayRecord?.checkOut ?? null),
    metDailyTarget: hoursDeficitToday === null && !!todayRecord?.checkOut,
    hoursDeficit: hoursDeficitToday,
    hoursToday,
    isOngoing, // true = still working, no checkout yet
    department: null as string | null, // filled below
  };

  // ── Previous working day panel ──
  // Walk backwards from today to find the most recent working day with a record
  let prevRecord = null;
  let prevDateStr = null;

  const todayIst = istToday();
  const cursor = new Date(todayIst.getTime() - 24 * 60 * 60 * 1000); // yesterday in IST

  for (let i = 0; i < 10; i++) {
    const day = cursor.getUTCDay();
    const dStr = toDateStr(cursor);

    if (day !== 0 && day !== 6 && !isHoliday(dStr)) {
      const rec = await prisma.attendance.findFirst({
        where: { userId, date: cursor },
      });
      if (rec) {
        prevRecord = rec;
        prevDateStr = dStr;
        break;
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  let prevHours = 0;

  if (prevRecord?.checkIn && prevRecord?.checkOut) {
    prevHours = Number(
      (
        (new Date(prevRecord.checkOut).getTime() -
          new Date(prevRecord.checkIn).getTime()) /
        (1000 * 60 * 60)
      ).toFixed(2),
    );
  }

  const prevHoursDeficit = calcHoursDeficit(
    prevRecord?.checkIn ?? null,
    prevRecord?.checkOut ?? null,
  );

  const previousDayPanel = prevRecord
    ? {
        date: prevDateStr,
        status: prevRecord.status,
        checkIn: formatTime(prevRecord.checkIn),
        checkOut: formatTime(prevRecord.checkOut),
        hoursDeficit: prevHoursDeficit,
        metDailyTarget: prevHoursDeficit === null && !!prevRecord.checkOut,
        totalHours: prevHours,
      }
    : null;

  // ── Fill department in today panel ──
  const employee = await prisma.user.findUnique({
    where: { id: userId },
    include: { department: true },
  });
  todayPanel.department = employee?.department?.name ?? null;

  // ── Month summary counts ──
  const presentCount = records.filter((r) => r.status === "PRESENT").length;
  const absentCount = records.filter((r) => r.status === "ABSENT").length;

  return {
    month,
    year,
    calendar,
    todayPanel,
    previousDayPanel,
    monthlySummary: {
      present: presentCount,
      absent: absentCount,
    },
  };
};

// ── Monthly Report Service ──

export const getMonthlyReportService = async (
  userId: string,
  month: number, // 1-12
  year: number,
) => {
  const now = new Date();
  const monthIndex = month - 1;
  const monthStart = utcDate(year, monthIndex, 1);
  const monthEnd = utcDate(year, monthIndex + 1, 0); // last day of month

  const todayStr = toDateStr(istToday());

  // ── Fetch all records for the month ──
  const records = await prisma.attendance.findMany({
    where: {
      userId,
      date: { gte: monthStart, lte: monthEnd },
    },
    orderBy: { date: "asc" },
  });

  const recordMap = new Map(
    records.map((r) => [toDateStr(new Date(r.date)), r]),
  );

  // ── Build all days of the month (UTC-safe, no date-fns local time issue) ──
  const allDays: Date[] = [];
  const cursor = new Date(monthStart);
  while (cursor <= monthEnd) {
    allDays.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  // Working days = Mon–Fri excluding holidays, only up to today (not full future month)
  const workingDays = allDays.filter((d) => {
    const day = d.getUTCDay();
    if (day === 0 || day === 6) return false;
    if (isHoliday(d.toISOString().split("T")[0])) return false;
    return toDateStr(d) <= todayStr; // only count days that have passed or are today
  });

  // ── Summary cards ──
  const presentCount = records.filter((r) => r.status === "PRESENT").length;
  const absentCount = records.filter((r) => r.status === "ABSENT").length;

  const totalHours = records
    .filter((r) => r.checkIn || (r.status === "PRESENT" && !r.checkIn))
    .reduce((sum, r) => {
      if (r.checkIn && r.checkOut) {
        // Completed day — use actual duration
        return (
          sum +
          (new Date(r.checkOut!).getTime() - new Date(r.checkIn!).getTime()) /
            (1000 * 60 * 60)
        );
      }
      if (r.checkIn && !r.checkOut) {
        // Still working — count live hours so far (checkIn to now)
        const diffMs = now.getTime() - new Date(r.checkIn).getTime();
        return sum + (diffMs > 0 ? diffMs / (1000 * 60 * 60) : 0);
      }
      // Approved request — no checkIn/checkOut, use stored workingHours
      return sum + (r.workingHours ?? 9);
    }, 0);

  // Days where employee checked in but worked less than 9 hours
  // For ongoing day, use live hours so far
  const shortDays = records.filter((r) => {
    if (!r.checkIn) return false;
    const hours = r.checkOut
      ? (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
        (1000 * 60 * 60)
      : (now.getTime() - new Date(r.checkIn).getTime()) / (1000 * 60 * 60);
    return hours < 9;
  }).length;

  // Total hours deficit this month (how many hours below 9 * presentDays)
  const expectedHours = presentCount * 9;
  const hoursDeficit = Number(
    Math.max(0, expectedHours - totalHours).toFixed(2),
  );

  const summary = {
    workingDays: workingDays.length,
    presentDays: presentCount,
    absentDays: absentCount,
    shortDays,
    totalHours: Number(totalHours.toFixed(2)),
    hoursDeficit,
  };

  // ── Detailed log — all days including weekends ──
  let rowNumber = 1;

  const log = allDays.map((day) => {
    const dateStr = toDateStr(day);
    const utcDay = day.getUTCDay();
    const isWeekend = utcDay === 0 || utcDay === 6;
    const isToday = dateStr === todayStr;
    const isFuture = dateStr > todayStr;
    const record = recordMap.get(dateStr);

    const dayName = day.toLocaleDateString("en-IN", {
      weekday: "short",
      timeZone: "UTC",
    }); // Mon, Tue, etc.

    const dateFmt = day.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      timeZone: "UTC",
    }); // Feb 2, Mar 5, etc.

    if (isWeekend) {
      return {
        rowNumber: null, // shown as — in UI
        date: dateFmt,
        dateRaw: dateStr,
        day: dayName,
        isWeekend: true,
        isToday: false,
        isFuture: false,
        checkIn: null,
        checkOut: null,
        workingHours: null,
        status: "WEEKEND",
        note: null,
        hoursDeficit: null,
      };
    }

    if (isFuture || (!record && !isToday)) {
      return {
        rowNumber: null,
        date: dateFmt,
        dateRaw: dateStr,
        day: dayName,
        isWeekend: false,
        isToday: false,
        isFuture,
        checkIn: null,
        checkOut: null,
        workingHours: null,
        status: null,
        note: null,
        hoursDeficit: null,
      };
    }

    // Today with no record yet
    if (isToday && !record) {
      const istHour = new Date(
        now.getTime() + 5.5 * 60 * 60 * 1000,
      ).getUTCHours();
      const past2PM = istHour >= 14;
      const currentRow = rowNumber++;
      return {
        rowNumber: currentRow,
        date: dateFmt,
        dateRaw: dateStr,
        day: dayName,
        isWeekend: false,
        isToday: true,
        isFuture: false,
        checkIn: null,
        checkOut: null,
        workingHours: null,
        status: past2PM ? "UNCONFIRMED" : "NOT_CHECKED_IN",
        note: "Today",
        hoursDeficit: null,
      };
    }

    // At this point record is guaranteed to exist
    if (!record) return null;
    let workingHours: string | null = null;
    if (record.checkIn && record.checkOut) {
      const diffMs =
        new Date(record.checkOut).getTime() -
        new Date(record.checkIn).getTime();
      const h = Math.floor(diffMs / (1000 * 60 * 60));
      const m = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
      workingHours = `${h}h ${String(m).padStart(2, "0")}m`;
    } else if (isToday && record.checkIn) {
      workingHours = "ongoing";
    }

    // Hours deficit note for the note column
    const hoursDeficit =
      record.checkIn && record.checkOut
        ? calcHoursDeficit(record.checkIn, record.checkOut)
        : null;

    // Note: "Today" for today, "-Xh Ym" if short of 9h, null otherwise
    let note: string | null = null;
    if (isToday) {
      note = "Today";
    } else if (hoursDeficit && hoursDeficit > 0) {
      const h = Math.floor(hoursDeficit);
      const m = Math.round((hoursDeficit - h) * 60);
      note = m > 0 ? `-${h}h ${String(m).padStart(2, "0")}m` : `-${h}h`;
    }

    const currentRow = rowNumber++;

    return {
      rowNumber: currentRow,
      date: dateFmt,
      dateRaw: dateStr,
      day: dayName,
      isWeekend: false,
      isToday,
      isFuture: false,
      checkIn: formatTime(record.checkIn),
      checkOut: formatTime(record.checkOut),
      workingHours,
      status: record.status,
      note,
      hoursDeficit,
    };
  });

  return { month, year, summary, log };
};

// ── Monthly Report Export Service ──

export const exportMonthlyReportService = async (
  userId: string,
  month: number,
  year: number,
  format: "excel" | "pdf",
) => {
  const monthIndex = month - 1;
  const monthStart = utcDate(year, monthIndex, 1);
  const monthEnd = utcDate(year, monthIndex + 1, 0);

  const records = await prisma.attendance.findMany({
    where: {
      userId,
      date: { gte: monthStart, lte: monthEnd },
    },
    include: { user: { include: { department: true } } },
    orderBy: { date: "asc" },
  });

  // Build rows in the same format the existing generators expect
  const rows = records.map((r) => ({
    employeeId: r.user.employeeId,
    name: r.user.name,
    date: new Date(r.date).toLocaleDateString("en-IN", { timeZone: "UTC" }),
    checkIn: r.checkIn
      ? new Date(r.checkIn).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Kolkata",
        })
      : "",
    checkOut: r.checkOut
      ? new Date(r.checkOut).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Kolkata",
        })
      : "",
    workingHours:
      r.checkIn && r.checkOut
        ? Number(
            (
              (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
              (1000 * 60 * 60)
            ).toFixed(2),
          )
        : "",
    status: r.status,
  }));

  if (format === "excel") {
    return generateExcel(rows, {
      include: { loginLogout: true, workingHours: true, monthlySummary: false },
    });
  }

  return generatePDF(rows, { analyticsCharts: false, monthlySummary: false });
};

// ── Unified Attendance Report Service ──
// Supports modes: today | day | range | month | year

export type ReportMode = "today" | "day" | "range" | "month" | "year";

interface ReportParams {
  mode: ReportMode;
  date?: string; // YYYY-MM-DD for today/day
  from?: string; // YYYY-MM-DD for range
  to?: string; // YYYY-MM-DD for range
  month?: number; // 1-12 for month mode
  year?: number; // for month/year mode
}

const buildDateRange = (
  params: ReportParams,
): { start: Date; end: Date; label: string } => {
  const now = new Date();
  const todayStr = toDateStr(istToday());

  switch (params.mode) {
    case "today": {
      const d = istToday();
      return { start: d, end: d, label: "Today" };
    }
    case "day": {
      const [y, m, dd] = (params.date || todayStr).split("-").map(Number);
      const d = utcDate(y, m - 1, dd);
      const label = d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
      return { start: d, end: d, label };
    }
    case "range": {
      const [fy, fm, fd] = (params.from || todayStr).split("-").map(Number);
      const [ty, tm, td] = (params.to || todayStr).split("-").map(Number);
      const start = utcDate(fy, fm - 1, fd);
      const end = utcDate(ty, tm - 1, td);
      return { start, end, label: `${params.from} to ${params.to}` };
    }
    case "month": {
      const ist = new Date(new Date().getTime() + 5.5 * 60 * 60 * 1000);
      const y = params.year || ist.getUTCFullYear();
      const m = (params.month || ist.getUTCMonth() + 1) - 1;
      const start = utcDate(y, m, 1);
      const end = utcDate(y, m + 1, 0);
      const monthName = new Date(Date.UTC(y, m, 1)).toLocaleString("en-IN", {
        month: "long",
        timeZone: "UTC",
      });
      return { start, end, label: `${monthName} ${y}` };
    }
    case "year": {
      const ist = new Date(new Date().getTime() + 5.5 * 60 * 60 * 1000);
      const y = params.year || ist.getUTCFullYear();
      return {
        start: utcDate(y, 0, 1),
        end: utcDate(y, 11, 31),
        label: `${y}`,
      };
    }
  }
};

export const getAttendanceReportService = async (
  userId: string,
  params: ReportParams,
) => {
  const now = new Date();
  const todayStr = toDateStr(istToday());
  const { start, end, label } = buildDateRange(params);

  const records = await prisma.attendance.findMany({
    where: { userId, date: { gte: start, lte: end } },
    orderBy: { date: "asc" },
  });

  const recordMap = new Map(
    records.map((r) => [toDateStr(new Date(r.date)), r]),
  );
  // For single-day modes, build the day directly; otherwise use UTC-safe loop
  const allDays: Date[] = [];
  if (params.mode === "today" || params.mode === "day") {
    allDays.push(start);
  } else {
    const rangeCursor = new Date(start);
    while (rangeCursor <= end) {
      allDays.push(new Date(rangeCursor));
      rangeCursor.setUTCDate(rangeCursor.getUTCDate() + 1);
    }
  }
  // Summary (only meaningful for range/month/year)
  const showSummary = params.mode !== "today" && params.mode !== "day";
  const workingDays = allDays.filter((d) => {
    const day = d.getUTCDay();
    if (day === 0 || day === 6) return false;
    if (isHoliday(d.toISOString().split("T")[0])) return false;
    return toDateStr(d) <= todayStr; // only count days up to today
  });
  const presentCount = records.filter((r) => r.status === "PRESENT").length;
  const absentCount = records.filter((r) => r.status === "ABSENT").length;
  const totalHours = records
    .filter((r) => r.checkIn || (r.status === "PRESENT" && !r.checkIn))
    .reduce((sum, r) => {
      if (r.checkIn && r.checkOut) {
        return (
          sum +
          (new Date(r.checkOut!).getTime() - new Date(r.checkIn!).getTime()) /
            (1000 * 60 * 60)
        );
      }
      if (r.checkIn && !r.checkOut) {
        // Still working — live hours so far
        const diffMs = now.getTime() - new Date(r.checkIn).getTime();
        return sum + (diffMs > 0 ? diffMs / (1000 * 60 * 60) : 0);
      }
      return sum + (r.workingHours ?? 9);
    }, 0);
  const shortDays = records.filter((r) => {
    if (!r.checkIn) return false;
    const hours = r.checkOut
      ? (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
        (1000 * 60 * 60)
      : (now.getTime() - new Date(r.checkIn).getTime()) / (1000 * 60 * 60);
    return hours < 9;
  }).length;
  const hoursDeficit = Number(
    Math.max(0, presentCount * 9 - totalHours).toFixed(2),
  );

  const summary = showSummary
    ? {
        workingDays: workingDays.length,
        presentDays: presentCount,
        absentDays: absentCount,
        shortDays,
        totalHours: Number(totalHours.toFixed(2)),
        hoursDeficit,
      }
    : null;

  // Log rows
  let rowNumber = 1;
  const log = allDays
    .map((day) => {
      const dateStr = toDateStr(day);
      const utcDay = day.getUTCDay();
      const isWeekend = utcDay === 0 || utcDay === 6;
      const isToday = dateStr === todayStr;
      const isFuture = dateStr > todayStr;
      const record = recordMap.get(dateStr);

      const dayName = day.toLocaleDateString("en-IN", {
        weekday: "short",
        timeZone: "UTC",
      });
      const dateFmt = day.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        timeZone: "UTC",
      });

      if (isWeekend)
        return {
          rowNumber: null,
          date: dateFmt,
          dateRaw: dateStr,
          day: dayName,
          isWeekend: true,
          isToday: false,
          isFuture: false,
          checkIn: null,
          checkOut: null,
          workingHours: null,
          status: "WEEKEND",
          note: null,
          hoursDeficit: null,
        };
      if (isFuture || (!record && !isToday))
        return {
          rowNumber: null,
          date: dateFmt,
          dateRaw: dateStr,
          day: dayName,
          isWeekend: false,
          isToday: false,
          isFuture,
          checkIn: null,
          checkOut: null,
          workingHours: null,
          status: null,
          note: null,
          hoursDeficit: null,
        };

      if (isToday && !record) {
        const istHour = new Date(
          now.getTime() + 5.5 * 60 * 60 * 1000,
        ).getUTCHours();
        const currentRow = rowNumber++;
        return {
          rowNumber: currentRow,
          date: dateFmt,
          dateRaw: dateStr,
          day: dayName,
          isWeekend: false,
          isToday: true,
          isFuture: false,
          checkIn: null,
          checkOut: null,
          workingHours: null,
          status: istHour >= 14 ? "UNCONFIRMED" : "NOT_CHECKED_IN",
          note: "Today",
          hoursDeficit: null,
        };
      }

      if (!record) {
        // Fallback: past day with no record that slipped through (should be caught above, but safety net)
        return {
          rowNumber: rowNumber++,
          date: dateFmt,
          dateRaw: dateStr,
          day: dayName,
          isWeekend: false,
          isToday: false,
          isFuture: false,
          checkIn: null,
          checkOut: null,
          workingHours: null,
          status: null,
          note: null,
          hoursDeficit: null,
        };
      }

      let workingHoursStr: string | null = null;
      if (record.checkIn && record.checkOut) {
        const diffMs =
          new Date(record.checkOut).getTime() -
          new Date(record.checkIn).getTime();
        const h = Math.floor(diffMs / (1000 * 60 * 60));
        const m = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
        workingHoursStr = `${h}h ${String(m).padStart(2, "0")}m`;
      } else if (isToday && record.checkIn) {
        workingHoursStr = "ongoing";
      }

      const deficit =
        record.checkIn && record.checkOut
          ? calcHoursDeficit(record.checkIn, record.checkOut)
          : null;
      let note: string | null = null;
      if (isToday) note = "Today";
      else if (deficit && deficit > 0) {
        const h = Math.floor(deficit);
        const m = Math.round((deficit - h) * 60);
        note = m > 0 ? `-${h}h ${String(m).padStart(2, "0")}m` : `-${h}h`;
      }

      return {
        rowNumber: rowNumber++,
        date: dateFmt,
        dateRaw: dateStr,
        day: dayName,
        isWeekend: false,
        isToday,
        isFuture: false,
        checkIn: formatTime(record.checkIn),
        checkOut: formatTime(record.checkOut),
        workingHours: workingHoursStr,
        status: record.status,
        note,
        hoursDeficit: deficit,
      };
    })
    .filter(Boolean);

  return { mode: params.mode, label, summary, showSummary, log };
};

export const exportAttendanceReportService = async (
  userId: string,
  params: ReportParams,
  format: "excel" | "pdf",
) => {
  const { start, end, label } = buildDateRange(params);

  const records = await prisma.attendance.findMany({
    where: { userId, date: { gte: start, lte: end } },
    include: { user: { include: { department: true } } },
    orderBy: { date: "asc" },
  });

  const rows = records.map((r) => ({
    employeeId: r.user.employeeId,
    name: r.user.name,
    date: new Date(r.date).toLocaleDateString("en-IN", { timeZone: "UTC" }),
    checkIn: r.checkIn
      ? new Date(r.checkIn).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Kolkata",
        })
      : "",
    checkOut: r.checkOut
      ? new Date(r.checkOut).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Kolkata",
        })
      : "",
    workingHours:
      r.checkIn && r.checkOut
        ? Number(
            (
              (new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) /
              (1000 * 60 * 60)
            ).toFixed(2),
          )
        : "",
    status: r.status,
  }));

  if (format === "excel")
    return generateExcel(rows, {
      include: { loginLogout: true, workingHours: true, monthlySummary: false },
    });
  return generatePDF(rows, { analyticsCharts: false, monthlySummary: false });
};
