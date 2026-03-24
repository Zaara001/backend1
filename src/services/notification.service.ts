import { prisma } from "../config/prisma.js";
import { NotificationType, Prisma } from "@prisma/client";
import { isNonWorkingDay } from "../config/holidays.js";

// IST-aware today — avoids date rollback before 05:30 IST
const istMidnightUTC = (): Date => {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

interface NotificationCandidate {
  type: NotificationType;
  title: string;
  message: string;
  dedupeKey: string;
  meta?: Record<string, unknown>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

const utcToday = (): Date => {
  const now = new Date();
  return new Date(istMidnightUTC().getTime());
};

const utcDate = (year: number, month: number, day: number): Date =>
  new Date(Date.UTC(year, month, day, 0, 0, 0, 0));

const toDateStr = (d: Date): string => d.toISOString().split("T")[0];

const PAGE_LABELS: Record<string, string> = {
  DAILY_ATTENDANCE: "Daily Attendance",
  MONTHLY_REPORT: "Monthly Report",
  ANALYTICS: "Analytics",
  PROFILE: "Profile",
};

// ─────────────────────────────────────────────────────────────────────────────
// GET notifications — compute candidates, upsert new ones, return all for user
// ─────────────────────────────────────────────────────────────────────────────

export const getUserNotificationsService = async (userId: string) => {
  const [reqNotifs, absentNotif, shortDayNotif, pageNotifs] = await Promise.all(
    [
      buildRequestStatusCandidates(userId),
      buildAbsentWithoutReasonCandidate(userId),
      buildShortDayCandidate(userId),
      buildPageAccessCandidates(userId),
    ],
  );

  const candidates: NotificationCandidate[] = [
    ...reqNotifs,
    ...(absentNotif ? [absentNotif] : []),
    ...(shortDayNotif ? [shortDayNotif] : []),
    ...pageNotifs,
  ];

  if (candidates.length > 0) {
    await prisma.userNotification.createMany({
      data: candidates.map((c) => ({
        userId,
        type: c.type,
        title: c.title,
        message: c.message,
        dedupeKey: c.dedupeKey,
        meta: (c.meta ?? {}) as Prisma.InputJsonValue,
      })),
      skipDuplicates: true,
    });
  }

  const notifications = await prisma.userNotification.findMany({
    where: { userId },
    orderBy: [{ isRead: "asc" }, { createdAt: "desc" }],
    take: 50,
  });

  return notifications;
};

// ─────────────────────────────────────────────────────────────────────────────
// MARK ONE AS READ
// ─────────────────────────────────────────────────────────────────────────────

export const markNotificationReadService = async (
  notificationId: string,
  userId: string,
) => {
  const notification = await prisma.userNotification.findFirst({
    where: { id: notificationId, userId },
  });

  if (!notification) throw new Error("Notification not found.");

  return prisma.userNotification.update({
    where: { id: notificationId },
    data: { isRead: true },
  });
};

// ─────────────────────────────────────────────────────────────────────────────
// MARK ALL AS READ
// ─────────────────────────────────────────────────────────────────────────────

export const markAllNotificationsReadService = async (userId: string) => {
  return prisma.userNotification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });
};

// ─────────────────────────────────────────────────────────────────────────────
// CANDIDATE BUILDERS
// ─────────────────────────────────────────────────────────────────────────────

const buildRequestStatusCandidates = async (
  userId: string,
): Promise<NotificationCandidate[]> => {
  const requests = await prisma.attendanceRequest.findMany({
    where: { userId, status: { in: ["APPROVED", "REJECTED"] } },
    orderBy: { updatedAt: "desc" },
    take: 20,
  });

  return requests.map((req) => {
    const dateStr = toDateStr(new Date(req.date));
    const isApproved = req.status === "APPROVED";
    return {
      type: isApproved
        ? NotificationType.REQUEST_APPROVED
        : NotificationType.REQUEST_REJECTED,
      title: isApproved
        ? "Attendance Request Approved ✓"
        : "Attendance Request Rejected",
      message: isApproved
        ? `Your attendance request for ${dateStr} was approved.${req.adminNote ? ` Note: ${req.adminNote}` : ""}`
        : `Your attendance request for ${dateStr} was rejected.${req.adminNote ? ` Reason: ${req.adminNote}` : ""}`,
      dedupeKey: `req-${req.id}-${req.status}`,
      meta: {
        requestId: req.id,
        date: dateStr,
        adminNote: req.adminNote ?? null,
      },
    };
  });
};

// ─────────────────────────────────────────────────────────────────────────────
// SHORT DAY — notify employee if they worked 30+ mins less than 9h target
// Checks yesterday's record — fires if workingHours < 8.5
// ─────────────────────────────────────────────────────────────────────────────
const buildShortDayCandidate = async (
  userId: string,
): Promise<NotificationCandidate | null> => {
  const today = utcToday();

  // Get yesterday (skip weekends AND holidays)
  let yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  while (
    yesterday.getUTCDay() === 0 ||
    yesterday.getUTCDay() === 6 ||
    isNonWorkingDay(toDateStr(yesterday))
  ) {
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  }

  const record = await prisma.attendance.findUnique({
    where: { userId_date: { userId, date: yesterday } },
  });

  // Only fire if PRESENT with checkout and worked < 8.5h (30+ mins short)
  if (!record) return null;
  if (record.status !== "PRESENT") return null;
  if (!record.checkIn || !record.checkOut) return null;
  if ((record.workingHours ?? 9) >= 8.5) return null;

  const yesterdayStr = toDateStr(yesterday);
  const h = record.workingHours ?? 0;
  const hrs = Math.floor(h);
  const mins = Math.round((h % 1) * 60);
  const shortBy = 9 - h;
  const shortHrs = Math.floor(shortBy);
  const shortMins = Math.round((shortBy % 1) * 60);

  const workedStr = mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  const shortStr =
    shortMins > 0 ? `${shortHrs}h ${shortMins}m` : `${shortHrs}h`;

  return {
    type: NotificationType.WEEKLY_HOURS_WARNING, // reusing existing enum — closest fit
    title: "⏱️ Short Day",
    message: `You worked ${workedStr} on ${yesterdayStr}, which is ${shortStr} below the 9h target.`,
    dedupeKey: `short-day-${yesterdayStr}`,
    meta: {
      date: yesterdayStr,
      workedHours: h,
      shortBy: Number(shortBy.toFixed(2)),
    },
  };
};

const buildAbsentWithoutReasonCandidate = async (
  userId: string,
): Promise<NotificationCandidate | null> => {
  const today = utcToday();

  let yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  while (
    yesterday.getUTCDay() === 0 ||
    yesterday.getUTCDay() === 6 ||
    isNonWorkingDay(toDateStr(yesterday))
  ) {
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  }

  const yesterdayStr = toDateStr(yesterday);

  // If yesterday itself is a non-working day, skip entirely
  if (isNonWorkingDay(yesterdayStr)) return null;

  const [record, request] = await Promise.all([
    prisma.attendance.findUnique({
      where: { userId_date: { userId, date: yesterday } },
    }),
    prisma.attendanceRequest.findUnique({
      where: { userId_date: { userId, date: yesterday } },
    }),
  ]);

  if (record?.checkIn || record?.status === "PRESENT") return null;
  if (request?.status === "APPROVED" || request?.status === "PENDING")
    return null;

  return {
    type: NotificationType.ABSENT_WITHOUT_REASON,
    title: "📋 Absent Without Check-in",
    message: `You were marked absent on ${yesterdayStr} with no check-in recorded. If this was an error, you can submit an attendance request.`,
    dedupeKey: `absent-${yesterdayStr}`,
    meta: {
      date: yesterdayStr,
      hasRejectedRequest: request?.status === "REJECTED",
    },
  };
};

const buildPageAccessCandidates = async (
  userId: string,
): Promise<NotificationCandidate[]> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { departmentId: true },
  });
  if (!user) return [];

  const [blockedRules, unblockRules] = await Promise.all([
    prisma.pageAccess.findMany({
      where: {
        isBlocked: true,
        OR: [
          { scope: "GLOBAL", scopeId: "" },
          { scope: "DEPARTMENT", scopeId: user.departmentId },
          { scope: "EMPLOYEE", scopeId: userId },
        ],
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.pageAccess.findMany({
      where: { isBlocked: false, scope: "EMPLOYEE", scopeId: userId },
    }),
  ]);

  const unblockPages = new Set(unblockRules.map((r) => r.page));
  const seenPages = new Set<string>();
  const candidates: NotificationCandidate[] = [];

  for (const rule of blockedRules) {
    if (unblockPages.has(rule.page) || seenPages.has(rule.page)) continue;
    seenPages.add(rule.page);

    const pageLabel = PAGE_LABELS[rule.page] ?? rule.page;
    const scopeLabel =
      rule.scope === "GLOBAL"
        ? "all employees"
        : rule.scope === "DEPARTMENT"
          ? "your department"
          : "you";

    candidates.push({
      type: NotificationType.PAGE_ACCESS_BLOCKED,
      title: "🔒 Page Access Restricted",
      message: `Your access to "${pageLabel}" has been restricted by the HR for ${scopeLabel}.`,
      dedupeKey: `page-blocked-${rule.page}-${rule.scope}-${rule.id}`,
      meta: { page: rule.page, scope: rule.scope },
    });
  }

  return candidates;
};

// ─────────────────────────────────────────────────────────────────────────────
// INSTANT PUSH — called immediately when admin approves or rejects a request
// Writes the notification directly to DB without waiting for the employee
// to open their notifications page.
// ─────────────────────────────────────────────────────────────────────────────

export const pushRequestNotification = async (
  userId: string,
  requestId: string,
  date: Date,
  action: "APPROVED" | "REJECTED",
  adminNote?: string | null,
): Promise<void> => {
  const dateStr = toDateStr(new Date(date));
  const isApproved = action === "APPROVED";

  await prisma.userNotification.upsert({
    where: {
      userId_dedupeKey: {
        userId,
        dedupeKey: `req-${requestId}-${action}`,
      },
    },
    update: {}, // already exists — no-op (idempotent)
    create: {
      userId,
      type: isApproved
        ? NotificationType.REQUEST_APPROVED
        : NotificationType.REQUEST_REJECTED,
      title: isApproved
        ? "Attendance Request Approved ✓"
        : "Attendance Request Rejected",
      message: isApproved
        ? `Your attendance request for ${dateStr} was approved.${adminNote ? ` Note: ${adminNote}` : ""}`
        : `Your attendance request for ${dateStr} was rejected.${adminNote ? ` Reason: ${adminNote}` : ""}`,
      dedupeKey: `req-${requestId}-${action}`,
      meta: {
        requestId,
        date: dateStr,
        adminNote: adminNote ?? null,
      } as Prisma.InputJsonValue,
      isRead: false,
    },
  });
};
