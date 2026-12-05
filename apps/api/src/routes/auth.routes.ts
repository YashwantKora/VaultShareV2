import crypto from "node:crypto";
import { Router, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import {
  generateRefreshToken,
  hashToken,
  REFRESH_COOKIE_NAME,
  REFRESH_TTL_DAYS,
  signAccessToken,
} from "../auth/tokens.js";
import { env } from "../config/env.js";
import { hashSecret, verifySecret } from "../crypto/passwords.js";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { sendPasswordResetOtpEmail } from "../services/email.js";

export const authRouter = Router();

const OTP_EXPIRY_MINUTES = 10;
const MAX_OTP_ATTEMPTS = 5;

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many authentication attempts. Please try again in 15 minutes." },
});

const otpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 6,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many password reset requests. Please try again later." },
});

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.string().trim().email("Valid email required").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Valid email required").toLowerCase(),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email("Valid email required").toLowerCase(),
  otp: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit verification code"),
  newPassword: z.string().min(8, "New password must be at least 8 characters").max(128),
});

function setRefreshCookie(res: Response, rawToken: string) {
  const isProd = env.NODE_ENV === "production";
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
    maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    path: "/api/auth",
  });
}

function clearRefreshCookie(res: Response) {
  const isProd = env.NODE_ENV === "production";
  res.clearCookie(REFRESH_COOKIE_NAME, {
    path: "/api/auth",
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
  });
}

async function issueSession(user: { id: string; name: string; email: string }) {
  const accessToken = signAccessToken(user);
  const rawRefresh = generateRefreshToken();
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(rawRefresh),
      expiresAt,
    },
  });

  return { accessToken, rawRefresh };
}

authRouter.post("/register", authRateLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    return;
  }

  const existing = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (existing) {
    res.status(409).json({ error: "An account with this email already exists" });
    return;
  }

  const passwordHash = await hashSecret(parsed.data.password);
  const user = await prisma.user.create({
    data: {
      name: parsed.data.name,
      email: parsed.data.email,
      passwordHash,
    },
    select: { id: true, name: true, email: true, createdAt: true },
  });

  const { accessToken, rawRefresh } = await issueSession(user);
  setRefreshCookie(res, rawRefresh);

  res.status(201).json({ accessToken, refreshToken: rawRefresh, user });
});

authRouter.post("/login", authRateLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Email and password are required" });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const valid = await verifySecret(user.passwordHash, parsed.data.password);
  if (!valid) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const { accessToken, rawRefresh } = await issueSession(user);
  setRefreshCookie(res, rawRefresh);

  res.json({
    accessToken,
    refreshToken: rawRefresh,
    user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
  });
});

authRouter.post("/forgot-password", otpRateLimiter, async (req, res) => {
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Valid email required" });
    return;
  }

  const genericResponse = {
    message:
      "If an account exists for that email, a 6-digit verification code has been sent.",
  };

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true, email: true, name: true },
  });

  if (!user) {
    res.json(genericResponse);
    return;
  }

  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = await hashSecret(otp);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  await prisma.$transaction([
    prisma.passwordResetOtp.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetOtp.create({
      data: {
        userId: user.id,
        otpHash,
        expiresAt,
      },
    }),
  ]);

  try {
    await sendPasswordResetOtpEmail({
      to: user.email,
      name: user.name,
      otp,
    });
  } catch (err) {
    console.error("Failed to send password reset OTP:", err);
  }

  res.json(genericResponse);
});

authRouter.post("/reset-password", otpRateLimiter, async (req, res) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid reset payload" });
    return;
  }

  const { email, otp, newPassword } = parsed.data;
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (!user) {
    res.status(400).json({ error: "Invalid or expired verification code" });
    return;
  }

  const record = await prisma.passwordResetOtp.findFirst({
    where: {
      userId: user.id,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!record) {
    res.status(400).json({ error: "Invalid or expired verification code" });
    return;
  }

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    await prisma.passwordResetOtp.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });
    res.status(400).json({ error: "Too many invalid attempts. Request a new code." });
    return;
  }

  const matches = await verifySecret(record.otpHash, otp);
  if (!matches) {
    const nextAttempts = record.attempts + 1;
    await prisma.passwordResetOtp.update({
      where: { id: record.id },
      data: {
        attempts: nextAttempts,
        ...(nextAttempts >= MAX_OTP_ATTEMPTS ? { usedAt: new Date() } : {}),
      },
    });
    res.status(400).json({ error: "Invalid or expired verification code" });
    return;
  }

  const nextPasswordHash = await hashSecret(newPassword);
  const now = new Date();

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: nextPasswordHash },
    }),
    prisma.passwordResetOtp.update({
      where: { id: record.id },
      data: { usedAt: now },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);

  clearRefreshCookie(res);
  res.json({
    ok: true,
    message: "Password updated and all active sessions signed out. You can now sign in.",
  });
});

authRouter.post("/refresh", async (req, res) => {
  const bodyToken =
    typeof req.body?.refreshToken === "string" ? req.body.refreshToken.trim() : "";
  const rawRefresh =
    (req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined) || bodyToken || undefined;
  if (!rawRefresh) {
    res.status(401).json({ error: "Missing refresh token" });
    return;
  }

  const tokenHash = hashToken(rawRefresh);
  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: { select: { id: true, name: true, email: true, createdAt: true } } },
  });

  if (!record || record.revokedAt || record.expiresAt <= new Date()) {
    clearRefreshCookie(res);
    res.status(401).json({ error: "Refresh token expired or revoked" });
    return;
  }

  await prisma.refreshToken.update({
    where: { id: record.id },
    data: { revokedAt: new Date() },
  });

  const { accessToken, rawRefresh: nextRefresh } = await issueSession(record.user);
  setRefreshCookie(res, nextRefresh);

  res.json({ accessToken, refreshToken: nextRefresh, user: record.user });
});

authRouter.post("/logout", async (req, res) => {
  const bodyToken =
    typeof req.body?.refreshToken === "string" ? req.body.refreshToken.trim() : "";
  const rawRefresh =
    (req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined) || bodyToken || undefined;
  if (rawRefresh) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(rawRefresh), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  clearRefreshCookie(res);
  res.json({ ok: true });
});

authRouter.post("/logout-all", requireAuth, async (req, res) => {
  await prisma.refreshToken.updateMany({
    where: { userId: req.user!.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  clearRefreshCookie(res);
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { id: true, name: true, email: true, createdAt: true },
  });
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ user });
});
