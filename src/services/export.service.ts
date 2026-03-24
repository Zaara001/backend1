import { prisma } from "../config/prisma.js";
import { startOfMonth } from "date-fns";
import { generateExcel } from "../utils/exports/excel.js";
import { generatePDF } from "../utils/exports/pdf.js";
import { generateCSV } from "../utils/exports/csv.js";
import { FileResponse } from "../types/file.types.js";
import { BranchLocation } from "@prisma/client";

interface ExportOptions {
  type:
    | "MONTHLY_ALL"
    | "DEPARTMENT_MONTHLY"
    | "TODAY"
    | "CUSTOM"
    | "EMPLOYEE_MONTHLY";
  departmentId?: string;
  employeeId?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  format: "excel" | "pdf" | "csv";
  include?: {
    loginLogout?: boolean;
    workingHours?: boolean;
    monthlySummary?: boolean;
    analyticsCharts?: boolean;
  };
  // "SHORT" is not a DB enum — it means PRESENT with workingHours < 9
  statuses?: ("PRESENT" | "ABSENT" | "SHORT")[];
}

export const exportReportService = async (
  options: ExportOptions,
): Promise<FileResponse> => {
  const { type, departmentId, startDate, endDate, format, location, statuses } =
    options;

  // ================= VALIDATION =================

  if (type === "CUSTOM") {
    if (!startDate || !endDate) {
      throw new Error(
        "Start date and end date are required for CUSTOM export.",
      );
    }
  }

  // ================= DEFAULT INCLUDE RULES =================

  let include = options.include ?? {};

  if (type === "MONTHLY_ALL") {
    include = {
      loginLogout: true,
      workingHours: true,
      monthlySummary: false,
      analyticsCharts: false,
    };
  }

  if (type === "DEPARTMENT_MONTHLY") {
    include = {
      loginLogout: true,
      workingHours: true,
      monthlySummary: false, // summary removed for department-wise
      analyticsCharts: false,
    };
  }

  if (type === "TODAY") {
    include = {
      loginLogout: true,
      workingHours: true,
      monthlySummary: false,
      analyticsCharts: false,
    };
  }

  if (type === "EMPLOYEE_MONTHLY") {
    if (!options.employeeId)
      throw new Error("employeeId is required for EMPLOYEE_MONTHLY export.");
    include = {
      loginLogout: true,
      workingHours: true,
      monthlySummary: true,
      analyticsCharts: false,
    };
  }

  // CUSTOM: use whatever the caller passed in

  // ================= DATE LOGIC =================

  let fromDate: Date;
  let toDate: Date;

  if (type === "MONTHLY_ALL" || type === "DEPARTMENT_MONTHLY") {
    const today = new Date();
    fromDate = startOfMonth(today);
    toDate = new Date();
    toDate.setHours(23, 59, 59, 999);
  } else if (type === "TODAY") {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    fromDate = today;
    toDate = new Date(today);
    toDate.setHours(23, 59, 59, 999);
  } else if (type === "EMPLOYEE_MONTHLY") {
    if (startDate && endDate) {
      fromDate = new Date(startDate);
      fromDate.setHours(0, 0, 0, 0);
      toDate = new Date(endDate);
      toDate.setHours(23, 59, 59, 999);
    } else {
      const today = new Date();
      fromDate = startOfMonth(today);
      toDate = new Date();
      toDate.setHours(23, 59, 59, 999);
    }
  } else {
    // CUSTOM
    fromDate = new Date(startDate!);
    fromDate.setHours(0, 0, 0, 0);
    toDate = new Date(endDate!);
    toDate.setHours(23, 59, 59, 999);
  }

  // ================= QUERY =================

  const attendances = await prisma.attendance.findMany({
    where: {
      date: {
        gte: fromDate,
        lte: toDate,
      },
      ...(type === "CUSTOM" && (departmentId || location)
        ? {
            user: {
              ...(departmentId ? { departmentId } : {}),
              ...(location ? { location: location as BranchLocation } : {}),
            },
          }
        : {}),
      ...(type === "EMPLOYEE_MONTHLY" && options.employeeId
        ? { userId: options.employeeId }
        : {}),
    },
    include: {
      user: {
        include: {
          department: true,
        },
      },
    },
    // MONTHLY_ALL & TODAY: date first, then employee name
    // DEPARTMENT_MONTHLY & CUSTOM: department first, then date, then name
    orderBy:
      type === "MONTHLY_ALL" || type === "TODAY"
        ? [{ date: "asc" }, { user: { name: "asc" } }]
        : [
            { user: { department: { name: "asc" } } },
            { date: "asc" },
            { user: { name: "asc" } },
          ],
  });

  // ================= STATUS FILTER =================
  // Only applied for CUSTOM exports when the admin selected specific statuses.
  // "SHORT" is not a DB column — it means PRESENT with workingHours < minDailyHours (9h).
  let filteredAttendances = attendances;
  if (type === "CUSTOM" && statuses && statuses.length > 0) {
    const wantPresent = statuses.includes("PRESENT");
    const wantAbsent = statuses.includes("ABSENT");
    const wantShort = statuses.includes("SHORT");

    filteredAttendances = attendances.filter((a) => {
      const isShort =
        a.status === "PRESENT" &&
        a.workingHours !== null &&
        a.workingHours !== undefined &&
        a.workingHours < 9;

      if (wantShort && isShort) return true;
      if (wantPresent && a.status === "PRESENT" && !isShort) return true;
      if (wantAbsent && a.status === "ABSENT") return true;
      return false;
    });
  }

  // ================= DATA TRANSFORMATION =================

  let rows: any[] = [];

  if (type === "EMPLOYEE_MONTHLY") {
    // First row is an employee info header, rest are slim daily rows (no repeated emp info)
    const first = filteredAttendances[0];
    const empInfo = first
      ? {
          employeeHeader: true,
          name: first.user.name,
          employeeId: first.user.employeeId,
          department: first.user.department?.name ?? "Unknown",
          location: (first.user as any).location ?? "—",
        }
      : null;

    const dataRows = filteredAttendances.map((a) => ({
      date: a.date?.toLocaleDateString("en-IN") ?? "",
      checkIn: a.checkIn
        ? a.checkIn.toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        : "",
      checkOut: a.checkOut
        ? a.checkOut.toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        : "",
      workingHours: a.workingHours ?? "",
      status: a.status,
    }));

    rows = empInfo ? [empInfo, ...dataRows] : dataRows;
  } else if (
    type === "DEPARTMENT_MONTHLY" ||
    (type === "CUSTOM" && !departmentId)
  ) {
    // Group by department; within each dept rows are already date → name ordered
    const grouped: Record<string, any[]> = {};

    filteredAttendances.forEach((a) => {
      const deptName = a.user.department?.name ?? "Unknown Department";

      if (!grouped[deptName]) {
        grouped[deptName] = [];
      }

      grouped[deptName].push({
        employeeId: a.user.employeeId,
        name: a.user.name,
        date: a.date?.toLocaleDateString("en-IN") ?? "",
        checkIn:
          include.loginLogout && a.checkIn
            ? a.checkIn.toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })
            : "",
        checkOut:
          include.loginLogout && a.checkOut
            ? a.checkOut.toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })
            : "",
        workingHours: include.workingHours ? (a.workingHours ?? "") : "",
        status: a.status,
      });
    });

    // Flatten with department header rows separating each group
    rows = Object.entries(grouped).flatMap(([dept, employees]) => [
      { departmentHeader: `Department: ${dept}` },
      ...employees,
    ]);
  } else {
    // MONTHLY_ALL, TODAY, CUSTOM with a specific department
    // Ordered date ASC → name ASC from the query above
    rows = filteredAttendances.map((a) => ({
      employeeId: a.user.employeeId,
      name: a.user.name,
      department: a.user.department?.name ?? "Unknown",
      date: a.date?.toLocaleDateString("en-IN") ?? "",
      checkIn:
        include.loginLogout && a.checkIn
          ? a.checkIn.toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            })
          : "",
      checkOut:
        include.loginLogout && a.checkOut
          ? a.checkOut.toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            })
          : "",
      workingHours: include.workingHours ? (a.workingHours ?? "") : "",
      status: a.status,
    }));
  }

  // ================= FILE GENERATION =================

  if (format === "excel") {
    return generateExcel(rows, { include });
  }

  if (format === "pdf") {
    return generatePDF(rows, {
      analyticsCharts: include.analyticsCharts ?? false,
      monthlySummary: include.monthlySummary ?? false,
    });
  }

  return generateCSV(rows);
};
