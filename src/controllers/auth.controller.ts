import { Request, Response } from "express";
import {
  loginUser,
  refreshUserToken,
  logoutUser,
} from "../services/auth.service.js";

// Shared cookie options — centralised so they never drift between login/refresh
const refreshCookieOptions = {
  httpOnly: true, // JS cannot read this cookie
  secure: process.env.NODE_ENV === "production", // HTTPS-only in prod
  sameSite: "lax" as const,
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days (matches token TTL)
  path: "/api/auth", // cookie only sent to auth routes
};

// ─── POST /api/auth/login ────────────────────────────────────────────────────

export const login = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ success: false, message: "Email and password are required" });
    }

    const ipAddress =
      (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
      req.socket.remoteAddress ||
      "unknown";
    const userAgent = req.headers["user-agent"] || "unknown";

    const { accessToken, refreshToken, user } = await loginUser(
      email.trim().toLowerCase(),
      password,
      ipAddress,
      userAgent,
    );

    res.cookie("refreshToken", refreshToken, refreshCookieOptions);

    return res.status(200).json({
      success: true,
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });
  } catch (error: any) {
    return res.status(401).json({ success: false, message: error.message });
  }
};

// ─── POST /api/auth/refresh ──────────────────────────────────────────────────

export const refresh = async (req: Request, res: Response) => {
  try {
    const incomingRefreshToken = req.cookies.refreshToken;

    if (!incomingRefreshToken) {
      return res
        .status(401)
        .json({ success: false, message: "No refresh token" });
    }

    const {
      accessToken,
      refreshToken: newRefreshToken,
      user,
    } = await refreshUserToken(incomingRefreshToken);

    // Rotate cookie — replace old refresh token with new one
    res.cookie("refreshToken", newRefreshToken, refreshCookieOptions);

    return res.status(200).json({
      success: true,
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });
  } catch (error: any) {
    // On reuse detection or expiry, also clear the cookie
    res.clearCookie("refreshToken", { path: "/api/auth" });
    return res.status(401).json({ success: false, message: error.message });
  }
};

// ─── POST /api/auth/logout ───────────────────────────────────────────────────

export const logout = async (req: Request, res: Response) => {
  const incomingRefreshToken = req.cookies.refreshToken;

  if (incomingRefreshToken) {
    await logoutUser(incomingRefreshToken);
  }

  res.clearCookie("refreshToken", { path: "/api/auth" });
  return res
    .status(200)
    .json({ success: true, message: "Logged out successfully" });
};
