-- AlterEnum
ALTER TYPE "AttendanceStatus" ADD VALUE 'UNCONFIRMED';

-- CreateTable
CREATE TABLE "ImportLog" (
    "id" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "importedBy" TEXT NOT NULL DEFAULT 'admin',
    "totalRows" INTEGER NOT NULL,
    "imported" INTEGER NOT NULL,

    CONSTRAINT "ImportLog_pkey" PRIMARY KEY ("id")
);
