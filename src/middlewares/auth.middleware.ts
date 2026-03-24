/**
 * Auth Middleware
 *
 * Verifies the access token JWT only — NO database query on every request.
 * The access token is short-lived (15 min) so we trust its payload directly.
 *
 * The DB is only hit on /refresh (every 15 min) to rotate the refresh token
 * and re-validate user status. This is the correct enterprise pattern.
 *
 * If you need real-time user status checks (e.g. deactivated mid-session),
 * consider Redis with a blocklist — but that's a separate concern.
 */

import { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../utils/jwt.js";

export const verifyToken = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Authorization header missing" });
    }

    const token = authHeader.split(" ")[1];
    const payload = verifyAccessToken(token);

    // Attach to request — available in all downstream controllers
    req.user = {
      id: payload.userId,
      role: payload.role,
      email: payload.email,
    };

    next();
  } catch (error) {
    // jwt.verify throws on expiry or invalid signature
    return res.status(401).json({ message: "Invalid or expired token" });
  }
};
