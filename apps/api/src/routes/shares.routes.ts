import fs from "node:fs/promises";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { signShareUnlockToken, verifyShareUnlockToken } from "../auth/tokens.js";
import { env } from "../config/env.js";
import { decryptBuffer } from "../crypto/envelope.js";
import { hashSecret, verifySecret } from "../crypto/passwords.js";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { buildContentDisposition } from "../utils/fileTypes.js";

export const sharesRouter = Router();

const createShareLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many shares created recently. Please slow down." },
});

const unlockShareLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many incorrect unlock attempts. Try again later." },
});

const createShareSchema = z.object({
  fileId: z.string().uuid(),
  recipientId: z.string().uuid().optional(),
  recipientEmail: z.string().email().toLowerCase().optional(),
  permission: z.enum(["VIEW", "DOWNLOAD"]),
  expiresAt: z.string().datetime().optional(),
  expiresInHours: z.coerce.number().min(0.1).max(24 * 365).optional(),
  password: z.string().min(4).max(128).optional().or(z.literal("")),
});

function computeShareStatus(share: { revokedAt: Date | null; expiresAt: Date }) {
  if (share.revokedAt) return "REVOKED";
  if (share.expiresAt <= new Date()) return "EXPIRED";
  return "ACTIVE";
}

sharesRouter.post("/", requireAuth, createShareLimiter, async (req, res) => {
  const parsed = createShareSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid share payload" });
    return;
  }

  const { fileId, recipientId, recipientEmail, permission, password } = parsed.data;
  if (!recipientId && !recipientEmail) {
    res.status(400).json({ error: "Select a registered recipient" });
    return;
  }

  const file = await prisma.fileObject.findFirst({
    where: { id: fileId, ownerId: req.user!.id },
  });
  if (!file) {
    res.status(404).json({ error: "File not found or not owned by you" });
    return;
  }

  const recipient = await prisma.user.findFirst({
    where: recipientId ? { id: recipientId } : { email: recipientEmail },
    select: { id: true, name: true, email: true },
  });

  if (!recipient) {
    res.status(404).json({ error: "Recipient must be a registered VaultShare user" });
    return;
  }

  if (recipient.id === req.user!.id) {
    res.status(400).json({ error: "You cannot share a file with yourself" });
    return;
  }

  const expiresAt = parsed.data.expiresAt
    ? new Date(parsed.data.expiresAt)
    : new Date(Date.now() + (parsed.data.expiresInHours ?? 24) * 60 * 60 * 1000);

  if (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
    res.status(400).json({ error: "Expiry date must be in the future" });
    return;
  }

  const cleanPassword = password && password.trim().length > 0 ? password.trim() : null;
  const passwordHash = cleanPassword ? await hashSecret(cleanPassword) : null;

  const share = await prisma.$transaction(async (tx) => {
    const created = await tx.share.create({
      data: {
        fileId: file.id,
        ownerId: req.user!.id,
        recipientId: recipient.id,
        permission,
        expiresAt,
        passwordHash,
      },
      include: {
        recipient: { select: { id: true, name: true, email: true } },
        file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        fileId: file.id,
        shareId: created.id,
        actorId: req.user!.id,
        action: "SHARE_CREATED",
        metadata: {
          recipientEmail: recipient.email,
          permission,
          expiresAt: expiresAt.toISOString(),
          passwordProtected: Boolean(passwordHash),
        },
      },
    });

    return created;
  });

  res.status(201).json({
    share: {
      id: share.id,
      fileId: share.fileId,
      permission: share.permission,
      expiresAt: share.expiresAt,
      revokedAt: share.revokedAt,
      hasPassword: Boolean(share.passwordHash),
      createdAt: share.createdAt,
      recipient: share.recipient,
      file: share.file,
      status: computeShareStatus(share),
    },
  });
});

sharesRouter.get("/sent", requireAuth, async (req, res) => {
  const shares = await prisma.share.findMany({
    where: { ownerId: req.user!.id },
    include: {
      recipient: { select: { id: true, name: true, email: true } },
      file: {
        select: {
          id: true,
          originalName: true,
          mimeType: true,
          sizeBytes: true,
          aiScan: { select: { riskLevel: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  res.json({
    shares: shares.map((s) => ({
      id: s.id,
      fileId: s.fileId,
      permission: s.permission,
      expiresAt: s.expiresAt,
      revokedAt: s.revokedAt,
      hasPassword: Boolean(s.passwordHash),
      accessCount: s.accessCount,
      lastAccessedAt: s.lastAccessedAt,
      createdAt: s.createdAt,
      recipient: s.recipient,
      file: s.file,
      status: computeShareStatus(s),
    })),
  });
});

sharesRouter.get("/received", requireAuth, async (req, res) => {
  const shares = await prisma.share.findMany({
    where: { recipientId: req.user!.id },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      file: {
        select: {
          id: true,
          originalName: true,
          mimeType: true,
          sizeBytes: true,
          briefSummary: true,
          briefCategory: true,
          briefKeyPoints: true,
          briefMode: true,
          aiScan: { select: { riskLevel: true, summary: true, scanMode: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  res.json({
    shares: shares.map((s) => ({
      id: s.id,
      fileId: s.fileId,
      permission: s.permission,
      expiresAt: s.expiresAt,
      revokedAt: s.revokedAt,
      hasPassword: Boolean(s.passwordHash),
      accessCount: s.accessCount,
      lastAccessedAt: s.lastAccessedAt,
      createdAt: s.createdAt,
      owner: s.owner,
      file: s.file,
      status: computeShareStatus(s),
    })),
  });
});

sharesRouter.patch("/:id/revoke", requireAuth, async (req, res) => {
  const shareId = String(req.params.id);
  const share = await prisma.share.findFirst({
    where: { id: shareId, ownerId: req.user!.id },
  });

  if (!share) {
    res.status(404).json({ error: "Share not found" });
    return;
  }

  if (share.revokedAt) {
    res.json({ share: { id: share.id, revokedAt: share.revokedAt, status: "REVOKED" } });
    return;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const rev = await tx.share.update({
      where: { id: share.id },
      data: { revokedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        fileId: share.fileId,
        shareId: share.id,
        actorId: req.user!.id,
        action: "SHARE_REVOKED",
      },
    });

    return rev;
  });

  res.json({
    share: {
      id: updated.id,
      revokedAt: updated.revokedAt,
      status: "REVOKED",
    },
  });
});

sharesRouter.post("/:id/unlock", requireAuth, unlockShareLimiter, async (req, res) => {
  const shareId = String(req.params.id);
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  const share = await prisma.share.findUnique({ where: { id: shareId } });
  if (!share || share.recipientId !== req.user!.id) {
    res.status(403).json({ error: "You do not have access to this share" });
    return;
  }

  if (share.revokedAt) {
    res.status(403).json({ error: "Access to this share has been revoked" });
    return;
  }

  if (share.expiresAt <= new Date()) {
    res.status(410).json({ error: "This share link has expired" });
    return;
  }

  if (!share.passwordHash) {
    const unlockToken = signShareUnlockToken(share.id, req.user!.id);
    res.json({ unlockToken });
    return;
  }

  const valid = await verifySecret(share.passwordHash, password);
  if (!valid) {
    await prisma.auditLog.create({
      data: {
        fileId: share.fileId,
        shareId: share.id,
        actorId: req.user!.id,
        action: "ACCESS_DENIED",
        metadata: { reason: "Invalid share password" },
      },
    });
    res.status(401).json({ error: "Incorrect share password" });
    return;
  }

  await prisma.auditLog.create({
    data: {
      fileId: share.fileId,
      shareId: share.id,
      actorId: req.user!.id,
      action: "SHARE_UNLOCK",
    },
  });

  const unlockToken = signShareUnlockToken(share.id, req.user!.id);
  res.json({ unlockToken });
});

sharesRouter.get("/:id/content", requireAuth, async (req, res) => {
  const shareId = String(req.params.id);
  const mode = req.query.mode === "download" ? "download" : "view";

  const share = await prisma.share.findUnique({
    where: { id: shareId },
    include: { file: true },
  });

  if (!share || share.recipientId !== req.user!.id) {
    res.status(403).json({ error: "You are not authorized for this share" });
    return;
  }

  if (share.revokedAt) {
    await prisma.auditLog.create({
      data: {
        fileId: share.fileId,
        shareId: share.id,
        actorId: req.user!.id,
        action: "ACCESS_DENIED",
        metadata: { reason: "Revoked share", mode },
      },
    });
    res.status(403).json({ error: "Access to this share has been revoked" });
    return;
  }

  if (share.expiresAt <= new Date()) {
    await prisma.auditLog.create({
      data: {
        fileId: share.fileId,
        shareId: share.id,
        actorId: req.user!.id,
        action: "ACCESS_DENIED",
        metadata: { reason: "Expired share", mode },
      },
    });
    res.status(410).json({ error: "This share has expired" });
    return;
  }

  if (share.passwordHash) {
    const unlockHeader = req.headers["x-share-unlock"];
    const unlockToken = typeof unlockHeader === "string" ? unlockHeader : "";
    if (!verifyShareUnlockToken(unlockToken, share.id, req.user!.id)) {
      res.status(423).json({
        error: "This share is password-protected",
        requiresPassword: true,
      });
      return;
    }
  }

  if (mode === "download" && share.permission !== "DOWNLOAD") {
    await prisma.auditLog.create({
      data: {
        fileId: share.fileId,
        shareId: share.id,
        actorId: req.user!.id,
        action: "ACCESS_DENIED",
        metadata: { reason: "Download attempted on VIEW-only share" },
      },
    });
    res.status(403).json({ error: "This share is View-Only. Downloading is disabled." });
    return;
  }

  const ciphertext = await fs.readFile(share.file.storagePath);
  const plain = decryptBuffer(
    ciphertext,
    {
      wrappedDek: share.file.wrappedDek,
      dekIv: share.file.dekIv,
      dekAuthTag: share.file.dekAuthTag,
      fileIv: share.file.fileIv,
      fileAuthTag: share.file.fileAuthTag,
    },
    env.fileMasterKeyBuffer
  );

  await prisma.$transaction([
    prisma.share.update({
      where: { id: share.id },
      data: {
        accessCount: { increment: 1 },
        lastAccessedAt: new Date(),
      },
    }),
    prisma.auditLog.create({
      data: {
        fileId: share.fileId,
        shareId: share.id,
        actorId: req.user!.id,
        action: mode === "download" ? "DOWNLOAD" : "VIEW",
      },
    }),
  ]);

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Content-Type", share.file.mimeType);
  res.setHeader("Content-Disposition", buildContentDisposition(mode, share.file.originalName));
  res.send(plain);
});
