import { prisma } from "../config/prisma.js";
import { BlockablePage, AccessScope } from "@prisma/client";

export const ALL_PAGES: BlockablePage[] = [
  "DAILY_ATTENDANCE",
  "MONTHLY_REPORT",
  "ANALYTICS",
  "PROFILE",
];

// ── ADMIN: Get all page access rules ──
export const getPageAccessService = async () => {
  const rules = await prisma.pageAccess.findMany({
    orderBy: [{ scope: "asc" }, { page: "asc" }],
  });
  return rules;
};

// ── ADMIN: Upsert a block rule ──
export const upsertPageAccessService = async (
  page: BlockablePage,
  scope: AccessScope,
  scopeId: string | null,
  isBlocked: boolean,
) => {
  return prisma.pageAccess.upsert({
    where: {
      page_scope_scopeId: {
        page,
        scope,
        scopeId: scopeId ?? "",
      },
    },
    update: { isBlocked },
    create: {
      page,
      scope,
      scopeId: scopeId ?? "",
      isBlocked,
    },
  });
};

// ── ADMIN: Delete a rule (unblock) ──
export const deletePageAccessService = async (id: string) => {
  return prisma.pageAccess.delete({ where: { id } });
};

// ── USER: Check which pages are blocked for a given user ──
// Priority: EMPLOYEE (most specific) → DEPARTMENT → GLOBAL
export const getBlockedPagesForUser = async (
  userId: string,
): Promise<BlockablePage[]> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { departmentId: true },
  });
  if (!user) return [];

  const rules = await prisma.pageAccess.findMany({
    where: {
      isBlocked: true,
      OR: [
        { scope: "GLOBAL", scopeId: "" },
        { scope: "DEPARTMENT", scopeId: user.departmentId },
        { scope: "EMPLOYEE", scopeId: userId },
      ],
    },
  });

  // For each page, check if there's an employee-level UNBLOCK that overrides
  // (We store isBlocked=false as an explicit unblock override)
  const unblockRules = await prisma.pageAccess.findMany({
    where: {
      isBlocked: false,
      scope: "EMPLOYEE",
      scopeId: userId,
    },
  });

  const unblockPages = new Set(unblockRules.map((r) => r.page));

  const blocked = new Set<BlockablePage>();
  for (const rule of rules) {
    if (!unblockPages.has(rule.page)) {
      blocked.add(rule.page);
    }
  }

  return Array.from(blocked);
};
