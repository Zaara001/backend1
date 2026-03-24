import jwt from "jsonwebtoken";

// ─── Access Token ────────────────────────────────────────────────────────────
// Short-lived (15 min). Carries everything the middleware needs so it doesn't
// need to hit the DB on every request.

export interface AccessTokenPayload {
  userId: string;
  role: string;
  email: string;
}

export const generateAccessToken = (
  userId: string,
  role: string,
  email: string,
): string => {
  return jwt.sign(
    { userId, role, email } as AccessTokenPayload,
    process.env.JWT_ACCESS_SECRET as string,
    { expiresIn: "15m" },
  );
};

export const verifyAccessToken = (token: string): AccessTokenPayload => {
  return jwt.verify(
    token,
    process.env.JWT_ACCESS_SECRET as string,
  ) as AccessTokenPayload;
};

// ─── Refresh Token ───────────────────────────────────────────────────────────
// Long-lived (7 days). Stored hashed in DB. Rotates on every use.
// Only carries userId — role/email come from DB on refresh.

export interface RefreshTokenPayload {
  userId: string;
}

export const generateRefreshToken = (userId: string): string => {
  return jwt.sign(
    { userId } as RefreshTokenPayload,
    process.env.JWT_REFRESH_SECRET as string,
    { expiresIn: "7d" },
  );
};

export const verifyRefreshToken = (token: string): RefreshTokenPayload => {
  return jwt.verify(
    token,
    process.env.JWT_REFRESH_SECRET as string,
  ) as RefreshTokenPayload;
};
