import { prisma } from "../config/prisma.js";

// IST-aware today — avoids date rollback before 05:30 IST
const istMidnightUTC = (): Date => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );
};

const utcToday = (): Date => {
  const now = new Date();
  return new Date(istMidnightUTC().getTime());
};

// ── EMPLOYEE: Submit request for today or a future date ──
export const submitAttendanceRequestService = async (
  userId: string,
  reason: string,
  dateStr?: string,
) => {
  const today = utcToday();

  if (!reason?.trim()) {
    throw new Error("Reason is required.");
  }

  // Parse and validate the requested date
  let requestDate: Date;
  if (dateStr) {
    const parsed = new Date(dateStr);
    if (isNaN(parsed.getTime())) {
      throw new Error("Invalid date provided.");
    }
    // Normalise to UTC midnight
    requestDate = new Date(
      Date.UTC(
        parsed.getUTCFullYear(),
        parsed.getUTCMonth(),
        parsed.getUTCDate(),
      ),
    );
  } else {
    requestDate = today;
  }

  // Block past dates
  if (requestDate < today) {
    throw new Error("You can only submit requests for today or future dates.");
  }

  // Block weekends
  const dow = requestDate.getUTCDay();
  if (dow === 0 || dow === 6) {
    throw new Error("Requests cannot be submitted for weekends.");
  }

  // If the requested date is today, block if already checked in
  if (requestDate.getTime() === today.getTime()) {
    const todayAttendance = await prisma.attendance.findUnique({
      where: { userId_date: { userId, date: today } },
    });
    if (todayAttendance?.checkIn) {
      throw new Error("You have already checked in today. No request needed.");
    }
  }

  // Block duplicate requests for the same date
  const existing = await prisma.attendanceRequest.findUnique({
    where: { userId_date: { userId, date: requestDate } },
  });

  if (existing) {
    if (existing.status === "PENDING") {
      throw new Error("You already have a pending request for this date.");
    }
    if (existing.status === "APPROVED") {
      throw new Error("Your request for this date has already been approved.");
    }
    throw new Error(
      "Your request for this date was rejected. Only one request per day is allowed.",
    );
  }

  const request = await prisma.attendanceRequest.create({
    data: {
      userId,
      date: requestDate,
      reason: reason.trim(),
    },
  });

  return request;
};

// ── EMPLOYEE: Get request status for a specific date (defaults to today) ──
export const getTodayRequestService = async (
  userId: string,
  dateStr?: string,
) => {
  const today = utcToday();
  let requestDate = today;

  if (dateStr) {
    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) {
      requestDate = new Date(
        Date.UTC(
          parsed.getUTCFullYear(),
          parsed.getUTCMonth(),
          parsed.getUTCDate(),
        ),
      );
    }
  }

  const request = await prisma.attendanceRequest.findUnique({
    where: { userId_date: { userId, date: requestDate } },
  });

  return request;
};

// ── ADMIN: Get all requests ──
export const getAttendanceRequestsService = async (status?: string) => {
  const requests = await prisma.attendanceRequest.findMany({
    where: status
      ? { status: status as "PENDING" | "APPROVED" | "REJECTED" }
      : undefined,
    include: {
      user: {
        include: { department: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return requests.map((r) => ({
    id: r.id,
    date: r.date.toISOString().split("T")[0],
    reason: r.reason,
    status: r.status,
    adminNote: r.adminNote,
    createdAt: r.createdAt,
    employee: {
      id: r.user.id,
      name: r.user.name,
      employeeId: r.user.employeeId,
      department: r.user.department?.name ?? "N/A",
    },
  }));
};

// ── ADMIN: Approve or Reject a request ──
export const reviewAttendanceRequestService = async (
  requestId: string,
  action: "APPROVED" | "REJECTED",
  adminNote?: string,
) => {
  const request = await prisma.attendanceRequest.findUnique({
    where: { id: requestId },
  });

  if (!request) throw new Error("Request not found.");
  if (request.status !== "PENDING") {
    throw new Error(
      `Request has already been ${request.status.toLowerCase()}.`,
    );
  }

  // Update the request status
  const updated = await prisma.attendanceRequest.update({
    where: { id: requestId },
    data: {
      status: action,
      adminNote: adminNote?.trim() || null,
    },
  });

  // If approved → upsert attendance as PRESENT with 9h working hours credited
  // BUT only if the requested date is TODAY or IN THE PAST
  // For future dates: the attendance will be applied on that day via cron/import
  if (action === "APPROVED") {
    const now = new Date();
    const todayUTC = new Date(istMidnightUTC().getTime());
    const requestDateUTC = new Date(request.date);
    const isTodayOrPast = requestDateUTC <= todayUTC;

    if (isTodayOrPast) {
      await prisma.attendance.upsert({
        where: { userId_date: { userId: request.userId, date: request.date } },
        update: {
          status: "PRESENT",
          workingHours: 9,
        },
        create: {
          userId: request.userId,
          date: request.date,
          status: "PRESENT",
          workingHours: 9,
        },
      });
    }
    // Future date: attendance will be applied by the cron job on that date,
    // which checks for APPROVED requests and marks them PRESENT.
  }

  return updated;
};
