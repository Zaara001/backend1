-- CreateEnum
CREATE TYPE "AlertType" AS ENUM ('CRITICAL', 'WARNING', 'INFO');

-- CreateEnum
CREATE TYPE "AlertCategory" AS ENUM ('DEPARTMENT', 'EMPLOYEE', 'SYSTEM');

-- CreateTable
CREATE TABLE "Alert" (
    "id" TEXT NOT NULL,
    "type" "AlertType" NOT NULL,
    "category" "AlertCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "entityId" TEXT,
    "entityType" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "isResolved" BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertSetting" (
    "id" TEXT NOT NULL,
    "deptBelowThresholdEnabled" BOOLEAN NOT NULL DEFAULT true,
    "employeeAbsentEnabled" BOOLEAN NOT NULL DEFAULT true,
    "newUserEnabled" BOOLEAN NOT NULL DEFAULT true,
    "monthlyReportEnabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "AlertSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ThresholdConfig" (
    "id" TEXT NOT NULL,
    "minAttendanceRate" INTEGER NOT NULL DEFAULT 70,
    "lateArrivalLimit" INTEGER NOT NULL DEFAULT 5,
    "consecutiveAbsenceDays" INTEGER NOT NULL DEFAULT 3,

    CONSTRAINT "ThresholdConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Alert_isRead_idx" ON "Alert"("isRead");

-- CreateIndex
CREATE INDEX "Alert_isResolved_idx" ON "Alert"("isResolved");

-- CreateIndex
CREATE INDEX "Alert_type_idx" ON "Alert"("type");

-- CreateIndex
CREATE INDEX "Alert_entityId_idx" ON "Alert"("entityId");
