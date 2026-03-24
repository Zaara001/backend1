/*
  Warnings:

  - The values [LATE] on the enum `AttendanceStatus` will be removed. If these variants are still used in the database, this will fail.
  - You are about to drop the column `isLate` on the `Attendance` table. All the data in the column will be lost.
  - You are about to drop the column `lateArrivalLimit` on the `ThresholdConfig` table. All the data in the column will be lost.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "AttendanceStatus_new" AS ENUM ('PRESENT', 'ABSENT', 'UNCONFIRMED');
ALTER TABLE "Attendance" ALTER COLUMN "status" TYPE "AttendanceStatus_new" USING ("status"::text::"AttendanceStatus_new");
ALTER TYPE "AttendanceStatus" RENAME TO "AttendanceStatus_old";
ALTER TYPE "AttendanceStatus_new" RENAME TO "AttendanceStatus";
DROP TYPE "AttendanceStatus_old";
COMMIT;

-- AlterTable
ALTER TABLE "Attendance" DROP COLUMN "isLate";

-- AlterTable
ALTER TABLE "ThresholdConfig" DROP COLUMN "lateArrivalLimit",
ADD COLUMN     "minDailyHours" DOUBLE PRECISION NOT NULL DEFAULT 9,
ADD COLUMN     "weeklyHoursTarget" DOUBLE PRECISION NOT NULL DEFAULT 45;
