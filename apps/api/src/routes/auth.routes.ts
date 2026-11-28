import { Router } from "express";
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

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.string().trim().email("Valid email required").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
});

function setRefreshCookie(
  res: Parameters<typeof authRouter.post>[1] extends (...args: infer A) => unknown ? A[1] : never,
  rawToken: string
) {
  const isProd = env.NODE_ENV === "production";
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
    maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    path: "/api/auth",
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

authRouter.post("/register", async (req, res) => {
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

  res.status(201).json({ accessToken, user });
});

authRouter.post("/login", async (req, res) => {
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
    user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
  });
});

authRouter.post("/refresh", async (req, res) => {
  const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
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
    res.clearCookie(REFRESH_COOKIE_NAME, { path: "/api/auth" });
    res.status(401).json({ error: "Refresh token expired or revoked" });
    return;
  }

  await prisma.refreshToken.update({
    where: { id: record.id },
    data: { revokedAt: new Date() },
  });

  const { accessToken, rawRefresh: nextRefresh } = await issueSession(record.user);
  setRefreshCookie(res, nextRefresh);

  res.json({ accessToken, user: record.user });
});

authRouter.post("/logout", async (req, res) => {
  const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (rawRefresh) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(rawRefresh), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  res.clearCookie(REFRESH_COOKIE_NAME, { path: "/api/auth" });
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

export const usersRouter = Router();

usersRouter.get("/search", requireAuth, async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const users = await prisma.user.findMany({
    where: {
      id: { not: req.user!.id },
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
    take: 10,
  });

  res.json({ users });
});
