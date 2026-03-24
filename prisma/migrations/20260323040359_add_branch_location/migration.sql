-- CreateEnum
CREATE TYPE "BranchLocation" AS ENUM ('BANGALORE', 'TRIVANDRUM');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "location" "BranchLocation" NOT NULL DEFAULT 'BANGALORE';
