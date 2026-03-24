-- CreateEnum
CREATE TYPE "BlockablePage" AS ENUM ('DAILY_ATTENDANCE', 'MONTHLY_REPORT', 'ANALYTICS', 'PROFILE');

-- CreateEnum
CREATE TYPE "AccessScope" AS ENUM ('GLOBAL', 'DEPARTMENT', 'EMPLOYEE');

-- CreateTable
CREATE TABLE "PageAccess" (
    "id" TEXT NOT NULL,
    "page" "BlockablePage" NOT NULL,
    "scope" "AccessScope" NOT NULL,
    "scopeId" TEXT,
    "isBlocked" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PageAccess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PageAccess_scope_idx" ON "PageAccess"("scope");

-- CreateIndex
CREATE INDEX "PageAccess_scopeId_idx" ON "PageAccess"("scopeId");

-- CreateIndex
CREATE UNIQUE INDEX "PageAccess_page_scope_scopeId_key" ON "PageAccess"("page", "scope", "scopeId");
