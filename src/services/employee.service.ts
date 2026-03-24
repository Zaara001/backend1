import { getDepartmentRole } from "../utils/roleUtil.js";
import { prisma } from "../config/prisma.js";

// ================= ADMIN: LIST =================

export const getEmployeesService = async (query: any) => {
  const {
    search = "",
    department,
    status,
    location,
    page = 1,
    limit = 10,
  } = query;

  const skip = (Number(page) - 1) * Number(limit);

  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const today = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );

  const where: any = {
    ...(search && {
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { employeeId: { contains: search, mode: "insensitive" } },
      ],
    }),
    ...(department && { department: { name: department } }),
    ...(status && { status: status.toUpperCase() }),
    ...(location && { location }),
  };

  const [employees, total] = await Promise.all([
    prisma.user.findMany({
      where,
      include: {
        department: true,
        attendances: {
          where: {
            date: today, // ✅ ONLY TODAY
          },
        },
      },
      skip,
      take: Number(limit),
    }),
    prisma.user.count({ where }),
  ]);

  const formatted = employees.map((emp) => {
    const todayAttendance = emp.attendances[0];

    // 🧠 INACTIVE USER → LIMITED DATA
    if (emp.status === "INACTIVE") {
      return {
        id: emp.id,
        employeeId: emp.employeeId,
        name: emp.name,
        role: getDepartmentRole(emp.department?.name || ""),
        department: emp.department?.name || "N/A",
        status: emp.status,

        // ❌ No attendance data
        todayStatus: "INACTIVE",
        checkIn: null,
        checkOut: null,
        hours: 0,
        location: emp.location,
      };
    }

    // ✅ ACTIVE USER → FULL DATA
    return {
      id: emp.id,
      employeeId: emp.employeeId,
      name: emp.name,
      role: getDepartmentRole(emp.department?.name || ""),
      department: emp.department?.name || "N/A",

      todayStatus: !todayAttendance
        ? "NOT_CHECKED_IN"
        : !todayAttendance.checkIn && todayAttendance.status === "PRESENT"
          ? "APPROVED"
          : !todayAttendance.checkIn
            ? "NOT_CHECKED_IN"
            : todayAttendance.checkIn && !todayAttendance.checkOut
              ? "WORKING"
              : todayAttendance.status,

      checkIn: todayAttendance?.checkIn || null,
      checkOut: todayAttendance?.checkOut || null,
      hours: (() => {
        if (!todayAttendance?.checkIn) return 0;
        // Has checkout — use stored workingHours
        if (todayAttendance.checkOut && todayAttendance.workingHours) {
          return todayAttendance.workingHours;
        }
        // Still working — calculate live hours from checkIn to now
        const checkInTime = new Date(todayAttendance.checkIn).getTime();
        const nowTime = Date.now();
        return Math.max(
          0,
          Number(((nowTime - checkInTime) / (1000 * 60 * 60)).toFixed(2)),
        );
      })(),

      // Attendance % = hours worked so far ÷ 9h target × 100
      attendancePercentage: (() => {
        const DAILY_TARGET_HOURS = 9;
        // Approved request with no checkIn — credit 9h
        if (
          !todayAttendance?.checkIn &&
          todayAttendance?.status === "PRESENT"
        ) {
          return Math.min(
            Math.round(
              ((todayAttendance.workingHours ?? 9) / DAILY_TARGET_HOURS) * 100,
            ),
            100,
          );
        }
        if (!todayAttendance?.checkIn) return 0;
        let hoursWorked = 0;
        if (todayAttendance.workingHours) {
          hoursWorked = todayAttendance.workingHours;
        } else {
          const checkInTime = new Date(todayAttendance.checkIn).getTime();
          const nowTime = Date.now();
          hoursWorked = Math.max(0, (nowTime - checkInTime) / (1000 * 60 * 60));
        }
        return Math.min(
          Math.round((hoursWorked / DAILY_TARGET_HOURS) * 100),
          100,
        );
      })(),

      status: emp.status,
      location: emp.location,
    };
  });

  return {
    data: formatted,
    pagination: {
      total,
      page: Number(page),
      limit: Number(limit),
    },
  };
};

// ================= ADMIN: SINGLE =================

export const getEmployeeByIdService = async (
  employeeId: string,
  query: any,
) => {
  const { month } = query;

  const startDate = month
    ? new Date(`${month}-01`)
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1);

  const endDate = new Date(startDate);
  endDate.setMonth(endDate.getMonth() + 1);

  const employee = await prisma.user.findUnique({
    where: { id: employeeId },
    include: {
      department: true,
    },
  });

  if (!employee) throw new Error("Employee not found");

  // 🔥 ✅ NEW CHANGE (HANDLE INACTIVE USER)
  if (employee.status === "INACTIVE") {
    return {
      profile: {
        name: employee.name,
        employeeId: employee.employeeId,
        role: getDepartmentRole(employee.department?.name || ""),
        department: employee.department?.name || "N/A",
        status: employee.status,
      },
      monthlySummary: null, // ❌ no summary
      attendance: [], // ❌ no attendance
    };
  }

  // ================= NORMAL FLOW =================

  const attendance = await prisma.attendance.findMany({
    where: {
      userId: employeeId,
      date: {
        gte: startDate,
        lt: endDate,
      },
    },
    orderBy: { date: "desc" },
  });

  const presentDays = attendance.filter((a) => a.status === "PRESENT").length;
  const absentDays = attendance.filter((a) => a.status === "ABSENT").length;
  const shortDays = attendance.filter(
    (a) => a.checkIn && a.checkOut && (a.workingHours ?? 0) < 9,
  ).length;

  const totalHours = attendance.reduce(
    (sum, a) => sum + (a.workingHours || 0),
    0,
  );

  const avgHours = attendance.length > 0 ? totalHours / attendance.length : 0;

  // Weekly hours for current week
  const WEEKLY_TARGET = 45;

  return {
    profile: {
      name: employee.name,
      employeeId: employee.employeeId,
      role: getDepartmentRole(employee.department?.name || ""),
      department: employee.department?.name || "N/A",
      status: employee.status,
    },
    monthlySummary: {
      presentDays,
      absentDays,
      shortDays,
      totalHours: Number(totalHours.toFixed(2)),
      avgHours: Number(avgHours.toFixed(2)),
    },
    attendance: attendance.map((a) => ({
      ...a,
      status:
        a.status === "PRESENT" && a.checkIn && a.checkOut
          ? (a.workingHours ?? 0) < 9
            ? "SHORT_DAY"
            : "FULL_DAY"
          : a.status,
    })),
  };
};

// ================= EMPLOYEE SELF =================

export const getMyProfileService = async (userId: string) => {
  const employee = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      department: true,
      attendances: {
        orderBy: { date: "desc" },
        take: 10,
      },
    },
  });

  if (!employee) throw new Error("User not found");

  return {
    profile: {
      name: employee.name,
      employeeId: employee.employeeId,
      role: getDepartmentRole(employee.department?.name || ""),
      department: employee.department?.name || "N/A",
      status: employee.status,
    },
    recentAttendance: employee.attendances,
  };
};

// ================= ADMIN: STAT BREAKDOWN BY LOCATION =================

export const getStatBreakdownService = async (type: string) => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const today = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );

  const employees = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    include: { department: true },
    orderBy: { name: "asc" },
  });

  let filtered = employees;
  let attendanceMap = new Map<string, any>();

  if (type !== "total") {
    const todayAttendance = await prisma.attendance.findMany({
      where: { date: today },
    });
    attendanceMap = new Map(todayAttendance.map((a) => [a.userId, a]));

    filtered = employees.filter((emp) => {
      const a = attendanceMap.get(emp.id);
      if (type === "present") return a && a.status === "PRESENT";
      if (type === "absent") return a && a.status === "ABSENT";
      if (type === "not_checked_in") return !a;
      return true;
    });
  }

  const format = (list: typeof employees) =>
    list.map((emp) => {
      const a = attendanceMap.get(emp.id);
      const checkIn = a?.checkIn
        ? new Date(a.checkIn).toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
            timeZone: "Asia/Kolkata",
          })
        : null;
      return {
        id: emp.id,
        employeeId: emp.employeeId,
        name: emp.name,
        department: emp.department?.name || "N/A",
        designation: (emp as any).designation || "—",
        location: emp.location,
        checkIn,
      };
    });

  const bangalore = format(filtered.filter((e) => e.location === "BANGALORE"));
  const trivandrum = format(
    filtered.filter((e) => e.location === "TRIVANDRUM"),
  );

  return { bangalore, trivandrum, total: filtered.length };
};