/**
 * Auth Service
 *
 * Role logic:
 *   Role is NEVER stored in the database.
 *   At every login and refresh, role is derived from the user's department:
 *     HR department  →  ADMIN
 *     All others     →  EMPLOYEE
 *
 *   This means:
 *     - HR staff automatically have admin access
 *     - If someone moves departments, their role updates on next login
 *     - No manual role management ever needed
 *
 * Session rules:
 *   - Max 3 active sessions per user (oldest evicted on 4th login)
 *   - Refresh tokens stored as bcrypt hashes in User.refreshTokens string array
 *   - Refresh token rotates on every /refresh call
 *   - Raw token never persisted — only bcrypt hash stored
 */

import bcrypt from "bcrypt";
import { prisma } from "../config/prisma.js";
import { ldapService } from "../ldap/ldap.service.js";
import { getDepartmentRole } from "../utils/roleUtil.js";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "../utils/jwt.js";

const MAX_SESSIONS = 3;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// ─────────────────────────────────────────────────────────────────────────────
// login
// ─────────────────────────────────────────────────────────────────────────────

export const loginUser = async (
  email: string,
  password: string,
  ipAddress: string,
  userAgent: string,
) => {
  // 1. LDAP verifies credentials — returns name, email, department
  const ldapUser = await ldapService.authenticate(email, password);
  if (!ldapUser) {
    throw new Error("Invalid credentials");
  }

  // 2. DB lookup — find user by email, include department for role derivation
  const user = await prisma.user.findUnique({
    where: { email: ldapUser.email },
    include: { department: true },
  });

  if (!user) {
    throw new Error("Account not found. Contact your administrator.");
  }
  if (user.status !== "ACTIVE") {
    throw new Error(
      "Your account has been deactivated. Contact your administrator.",
    );
  }

  // 3. Derive role from department — HR = ADMIN, everyone else = EMPLOYEE
  const role = getDepartmentRole(user.department.name);

  // 4. Generate tokens
  const accessToken = generateAccessToken(user.id, role, user.email);
  const refreshToken = generateRefreshToken(user.id);
  const hashedRefreshToken = await bcrypt.hash(refreshToken, 10);

  // 5. Enforce max 3 sessions — if at limit, evict oldest (first in array)
  let updatedTokens = [...user.refreshTokens, hashedRefreshToken];
  if (updatedTokens.length > MAX_SESSIONS) {
    updatedTokens = updatedTokens.slice(updatedTokens.length - MAX_SESSIONS);
  }

  // 6. Persist hashed token in User.refreshTokens array + stamp last login
  await prisma.user.update({
    where: { id: user.id },
    data: {
      refreshTokens: updatedTokens,
      lastLogin: new Date(),
    },
  });

  return {
    accessToken,
    refreshToken,
    user: { id: user.id, email: user.email, name: user.name, role },
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// refresh  (token rotation)
// ─────────────────────────────────────────────────────────────────────────────

export const refreshUserToken = async (incomingRefreshToken: string) => {
  // 1. Verify JWT signature + expiry (fast, no DB hit)
  let payload: { userId: string };
  try {
    payload = verifyRefreshToken(incomingRefreshToken);
  } catch {
    throw new Error("Invalid refresh token");
  }

  // 2. Load user and their stored hashed tokens
  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    include: { department: true },
  });

  if (!user) throw new Error("User not found");

  if (user.status !== "ACTIVE") {
    // Wipe all tokens — account deactivated
    await prisma.user.update({
      where: { id: user.id },
      data: { refreshTokens: [] },
    });
    throw new Error("Account deactivated.");
  }

  // 3. Find matching hashed token in the array
  let matchedIndex = -1;
  for (let i = 0; i < user.refreshTokens.length; i++) {
    const isMatch = await bcrypt.compare(
      incomingRefreshToken,
      user.refreshTokens[i],
    );
    if (isMatch) {
      matchedIndex = i;
      break;
    }
  }

  if (matchedIndex === -1) {
    // Token not found — possible reuse attack. Wipe ALL tokens for this user.
    await prisma.user.update({
      where: { id: user.id },
      data: { refreshTokens: [] },
    });
    throw new Error("Refresh token reuse detected. Please log in again.");
  }

  // 4. Derive role fresh from department (catches mid-session department changes)
  const role = getDepartmentRole(user.department.name);

  // 5. Rotate — issue new tokens, replace matched entry in array
  const newAccessToken = generateAccessToken(user.id, role, user.email);
  const newRefreshToken = generateRefreshToken(user.id);
  const newHashedRefreshToken = await bcrypt.hash(newRefreshToken, 10);

  const updatedTokens = [...user.refreshTokens];
  updatedTokens[matchedIndex] = newHashedRefreshToken;

  await prisma.user.update({
    where: { id: user.id },
    data: { refreshTokens: updatedTokens },
  });

  return {
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role,
    },
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// logout
// ─────────────────────────────────────────────────────────────────────────────

export const logoutUser = async (incomingRefreshToken: string) => {
  let userId: string | undefined;
  try {
    const payload = verifyRefreshToken(incomingRefreshToken);
    userId = payload.userId;
  } catch {
    return; // expired/invalid token — nothing to clean up
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { refreshTokens: true },
  });

  if (!user) return;

  // Find and remove just this session's token from the array
  const remainingTokens: string[] = [];
  for (const stored of user.refreshTokens) {
    const isMatch = await bcrypt.compare(incomingRefreshToken, stored);
    if (!isMatch) remainingTokens.push(stored);
  }

  await prisma.user.update({
    where: { id: userId },
    data: { refreshTokens: remainingTokens },
  });
};
