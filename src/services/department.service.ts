import { prisma } from "../config/prisma.js";

// IST-aware today — avoids date rollback before 05:30 IST
const istMidnightUTC = (): Date => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );
};

export const getDepartmentReportService = async () => {
  // Use UTC midnight to match @db.Date column stored as UTC
  const now = new Date();
  const selectedDate = new Date(istMidnightUTC().getTime());

  // Use UTC hour for office-end check (18:00 IST = 12:30 UTC)
  const currentHour = now.getUTCHours();
  const OFFICE_END_UTC = 12; // 6 PM IST = 12:30 UTC

  // ✅ 2. GET ALL DEPARTMENTS + ACTIVE USERS
  const departments = await prisma.department.findMany({
    include: {
      users: {
        where: { status: "ACTIVE" },
        select: { id: true },
      },
    },
  });

  // ✅ 3. GET ALL ATTENDANCE FOR THAT DAY
  const attendanceList = await prisma.attendance.findMany({
    where: {
      date: selectedDate,
    },
  });

  const attendanceMap = new Map(attendanceList.map((a) => [a.userId, a]));

  let totalEmployees = 0;

  const departmentData = departments.map((dept) => {
    const users = dept.users;
    const total = users.length;

    totalEmployees += total;

    let present = 0;
    let absent = 0;
    let notCheckedIn = 0;
    let totalHours = 0;
    let shortDays = 0;

    users.forEach((user) => {
      const a = attendanceMap.get(user.id);

      if (!a) {
        if (currentHour >= OFFICE_END_UTC) {
          absent++;
        } else {
          notCheckedIn++;
        }
        return;
      }

      // Approved request — no checkIn but status=PRESENT (admin credited attendance)
      if (!a.checkIn && a.status === "PRESENT") {
        present++;
        return;
      }

      if (!a.checkIn) {
        if (currentHour >= OFFICE_END_UTC) {
          absent++;
        } else {
          notCheckedIn++;
        }
        return;
      }

      if (a.status === "PRESENT") {
        present++;
      } else if (a.status === "ABSENT") {
        absent++;
      }

      totalHours += a.workingHours || 0;
      if (a.checkIn && a.checkOut && (a.workingHours || 0) < 9) shortDays++;
    });

    const attendanceRate =
      total === 0 ? 0 : Math.round((present / total) * 100);

    const avgHours = total === 0 ? 0 : Number((totalHours / total).toFixed(2));

    return {
      name: dept.name,
      totalEmployees: total,
      present,
      absent,
      shortDays,
      notCheckedIn,
      avgHours,
      attendanceRate,
    };
  });

  let bestDepartment = null;
  let lowestDepartment = null;

  if (departmentData.length > 0) {
    bestDepartment = departmentData.reduce((max, dept) =>
      dept.attendanceRate > max.attendanceRate ? dept : max,
    );

    lowestDepartment = departmentData.reduce((min, dept) =>
      dept.attendanceRate < min.attendanceRate ? dept : min,
    );
  }

  return {
    hasRecordsToday: attendanceList.length > 0,
    summary: {
      totalDepartments: departments.length,
      totalEmployees,
      bestDepartment: bestDepartment?.name || null,
      lowestDepartment: lowestDepartment?.name || null,
    },
    departments: departmentData,
  };
};

// ─────────────────────────────────────────────
// NEW: GET ALL DEPARTMENTS (for dropdowns etc.)
// ─────────────────────────────────────────────
export const getDepartmentsService = async () => {
  const departments = await prisma.department.findMany({
    orderBy: { name: "asc" },
    include: {
      _count: { select: { users: true } },
    },
  });

  return departments.map((d) => ({
    id: d.id,
    name: d.name,
    totalEmployees: d._count.users,
    createdAt: d.createdAt,
  }));
};

// ─────────────────────────────────────────────
// NEW: ADD DEPARTMENT (no duplicates)
// ─────────────────────────────────────────────
export const addDepartmentService = async (name: string) => {
  const trimmedName = name?.trim();

  if (!trimmedName) {
    throw new Error("Department name is required.");
  }

  // Check for duplicate (case-insensitive)
  const existing = await prisma.department.findFirst({
    where: { name: { equals: trimmedName, mode: "insensitive" } },
  });

  if (existing) {
    throw new Error(`Department "${trimmedName}" already exists.`);
  }

  const department = await prisma.department.create({
    data: { name: trimmedName },
  });

  return department;
};
