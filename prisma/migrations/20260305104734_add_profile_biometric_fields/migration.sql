-- AlterTable
ALTER TABLE "User" ADD COLUMN     "designation" TEXT,
ADD COLUMN     "deviceId" TEXT,
ADD COLUMN     "fingerprintRegistered" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "joinedDate" TIMESTAMP(3);
