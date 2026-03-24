import { getDepartmentRole } from "../utils/roleUtil.js";
import { prisma } from "../config/prisma.js";

// ================= LIST USERS + SUMMARY =================
// GET /api/admin/users?search=&department=&status=&page=&limit=

export const getUsersService = async (query: any) => {
  const search = (query.search as string) || "";
  const department = (query.department as string) || "";
  const status = (query.status as string) || "";
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;

  const skip = (page - 1) * limit;

  const where: any = {
    ...(search && {
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { employeeId: { contains: search, mode: "insensitive" } },
      ],
    }),
    ...(department && {
      department: { name: department },
    }),
    ...(status && {
      status: status.toUpperCase(),
    }),
  };

  const [users, total, active, inactive] = await Promise.all([
    prisma.user.findMany({
      where,
      include: { department: true },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.user.count({ where }),
    prisma.user.count({ where: { status: "ACTIVE" } }),
    prisma.user.count({ where: { status: "INACTIVE" } }),
  ]);

  return {
    summary: {
      total: await prisma.user.count(),
      active,
      inactive,
    },
    data: users.map((u) => ({
      id: u.id,
      employeeId: u.employeeId,
      name: u.name,
      email: u.email,
      department: u.department?.name || "N/A",
      role: getDepartmentRole(u.department?.name || ""),
      lastLogin: u.lastLogin || null,
      status: u.status,
    })),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

// ================= DEACTIVATE USER (ONE-WAY) =================
// PATCH /api/admin/users/:id/deactivate

export const deactivateUserService = async (
  userId: string,
  requesterId: string,
) => {
  if (userId === requesterId) {
    throw new Error("You cannot deactivate your own account.");
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });

  if (!user) throw new Error("User not found");

  if (user.status === "INACTIVE") {
    throw new Error("User is already inactive.");
  }

  await prisma.user.update({
    where: { id: userId },
    data: { status: "INACTIVE" },
  });
};
