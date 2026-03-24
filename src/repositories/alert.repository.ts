import { prisma } from "../config/prisma.js";
import { AlertType, AlertCategory } from "@prisma/client";

export interface CreateAlertInput {
  type: AlertType;
  category: AlertCategory;
  title: string;
  message: string;
  entityId?: string;
  entityType?: string;
}

export const alertRepository = {
  findUnresolved: async (title: string, entityId?: string) => {
    return prisma.alert.findFirst({
      where: {
        title,
        isResolved: false,
        ...(entityId ? { entityId } : {}),
      },
    });
  },

  create: async (data: CreateAlertInput) => {
    return prisma.alert.create({ data });
  },

  // Summary + list + settings + thresholds — all in one query batch
  getDashboard: async (
    filter: "ALL" | "UNREAD",
    page: number,
    limit: number,
  ) => {
    const where =
      filter === "UNREAD" ? { isRead: false, isResolved: false } : {};
    const skip = (page - 1) * limit;

    const [
      critical,
      warnings,
      info,
      resolved,
      data,
      total,
      settings,
      thresholds,
    ] = await Promise.all([
      prisma.alert.count({ where: { type: "CRITICAL", isResolved: false } }),
      prisma.alert.count({ where: { type: "WARNING", isResolved: false } }),
      prisma.alert.count({ where: { type: "INFO", isResolved: false } }),
      prisma.alert.count({ where: { isResolved: true } }),
      prisma.alert.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.alert.count({ where }),
      prisma.alertSetting.findFirst(),
      prisma.thresholdConfig.findFirst(),
    ]);

    return {
      summary: { critical, warnings, info, resolved },
      data,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
      settings: settings ?? {
        deptBelowThresholdEnabled: true,
        employeeAbsentEnabled: true,
        newUserEnabled: true,
        monthlyReportEnabled: true,
      },
      thresholds: thresholds ?? {
        minAttendanceRate: 70,
        consecutiveAbsenceDays: 3,
        weeklyHoursTarget: 45,
      },
    };
  },

  markAllRead: async () => {
    return prisma.alert.updateMany({
      where: { isRead: false },
      data: { isRead: true },
    });
  },

  resolve: async (id: string) => {
    return prisma.alert.update({
      where: { id },
      data: { isResolved: true, isRead: true, resolvedAt: new Date() },
    });
  },

  findById: async (id: string) => {
    return prisma.alert.findUnique({ where: { id } });
  },

  updateSettings: async (data: {
    deptBelowThresholdEnabled?: boolean;
    employeeAbsentEnabled?: boolean;
    newUserEnabled?: boolean;
    monthlyReportEnabled?: boolean;
  }) => {
    const existing = await prisma.alertSetting.findFirst();
    if (!existing) return prisma.alertSetting.create({ data });
    return prisma.alertSetting.update({ where: { id: existing.id }, data });
  },

  updateThresholds: async (data: {
    minAttendanceRate?: number;
    weeklyHoursTarget?: number;
    consecutiveAbsenceDays?: number;
  }) => {
    const existing = await prisma.thresholdConfig.findFirst();
    if (!existing) return prisma.thresholdConfig.create({ data });
    return prisma.thresholdConfig.update({ where: { id: existing.id }, data });
  },
};
