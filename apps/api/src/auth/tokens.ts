import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  type: "access";
}

export interface ShareUnlockPayload {
  shareId: string;
  userId: string;
  type: "share_unlock";
}

export const REFRESH_COOKIE_NAME = "vaultshare_refresh";
export const REFRESH_TTL_DAYS = 7;

export function signAccessToken(user: { id: string; email: string; name: string }): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      type: "access",
    } satisfies AccessTokenPayload,
    env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
  if (payload.type !== "access" || !payload.sub) {
    throw new Error("Invalid access token");
  }
  return payload;
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString("hex");
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function signShareUnlockToken(shareId: string, userId: string): string {
  return jwt.sign(
    {
      shareId,
      userId,
      type: "share_unlock",
    } satisfies ShareUnlockPayload,
    env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );
}

export function verifyShareUnlockToken(
  token: string,
  expectedShareId: string,
  expectedUserId: string
): boolean {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as ShareUnlockPayload;
    return (
      payload.type === "share_unlock" &&
      payload.shareId === expectedShareId &&
      payload.userId === expectedUserId
    );
  } catch {
    return false;
  }
}
