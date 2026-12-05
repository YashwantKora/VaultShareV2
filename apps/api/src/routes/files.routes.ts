import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { Router } from "express";
import multer from "multer";
import { runVaultBrief } from "../ai/vaultBrief.js";
import { runVaultScan } from "../ai/vaultScan.js";
import { env } from "../config/env.js";
import { decryptBuffer, encryptBuffer } from "../crypto/envelope.js";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import {
  buildContentDisposition,
  extractReadableText,
  MAX_FILE_SIZE_BYTES,
  resolveSupportedFile,
  verifyMagicBytes,
} from "../utils/fileTypes.js";

export const filesRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

filesRouter.post("/", requireAuth, upload.single("file"), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }

  const resolved = resolveSupportedFile(req.file.originalname, req.file.mimetype);
  if (!resolved) {
    res.status(400).json({
      error:
        "Unsupported file type. Supported: PDF, DOCX, TXT/MD/CSV/JSON/Code, and PNG/JPG/WEBP images.",
    });
    return;
  }

  if (!verifyMagicBytes(req.file.buffer, resolved.ext)) {
    res.status(400).json({
      error: "File content failed signature verification for the declared file type.",
    });
    return;
  }

  await fs.mkdir(env.storageDir, { recursive: true });
  const storageFileName = `${crypto.randomUUID()}.enc`;
  const storagePath = path.join(env.storageDir, storageFileName);

  const encrypted = encryptBuffer(req.file.buffer, env.fileMasterKeyBuffer);
  await fs.writeFile(storagePath, encrypted.ciphertext);

  const extractedText = await extractReadableText(req.file.buffer, resolved.ext);

  const [scanReport, briefReport] = await Promise.all([
    runVaultScan({
      buffer: req.file.buffer,
      fileName: req.file.originalname,
      mimeType: resolved.mimeType,
      extractedText,
      isImage: resolved.isImage,
      isPdf: resolved.isPdf,
    }),
    runVaultBrief({
      buffer: req.file.buffer,
      fileName: req.file.originalname,
      mimeType: resolved.mimeType,
      extractedText,
      isImage: resolved.isImage,
      isPdf: resolved.isPdf,
    }),
  ]);

  const created = await prisma.$transaction(async (tx) => {
    const file = await tx.fileObject.create({
      data: {
        ownerId: req.user!.id,
        originalName: req.file!.originalname,
        mimeType: resolved.mimeType,
        sizeBytes: req.file!.size,
        storagePath,
        wrappedDek: encrypted.wrappedDek,
        dekIv: encrypted.dekIv,
        dekAuthTag: encrypted.dekAuthTag,
        fileIv: encrypted.fileIv,
        fileAuthTag: encrypted.fileAuthTag,
        sha256: encrypted.sha256,
        briefSummary: briefReport.summary,
        briefCategory: briefReport.category,
        briefKeyPoints: briefReport.keyPoints,
        briefMode: briefReport.mode,
      },
    });

    const aiScan = await tx.aiScan.create({
      data: {
        fileId: file.id,
        riskLevel: scanReport.riskLevel,
        summary: scanReport.summary,
        findings: scanReport.findings as unknown as Prisma.InputJsonValue,
        recommendedPermission: scanReport.recommendedPermission,
        recommendedExpiryHours: scanReport.recommendedExpiryHours,
        scanMode: scanReport.scanMode,
      },
    });

    await tx.auditLog.createMany({
      data: [
        {
          fileId: file.id,
          actorId: req.user!.id,
          action: "UPLOAD",
          metadata: { sizeBytes: file.sizeBytes, mimeType: file.mimeType },
        },
        {
          fileId: file.id,
          actorId: req.user!.id,
          action: "SCAN",
          metadata: {
            riskLevel: aiScan.riskLevel,
            scanMode: aiScan.scanMode,
            findingsCount: scanReport.findings.length,
          },
        },
      ],
    });

    return { ...file, aiScan };
  });

  res.status(201).json({ file: sanitizeFileForOwner(created) });
});

filesRouter.get("/", requireAuth, async (req, res) => {
  const files = await prisma.fileObject.findMany({
    where: { ownerId: req.user!.id },
    include: {
      aiScan: true,
      shares: {
        select: { id: true, expiresAt: true, revokedAt: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const now = new Date();
  res.json({
    files: files.map((file) => ({
      ...sanitizeFileForOwner(file),
      activeShareCount: file.shares.filter((s) => !s.revokedAt && s.expiresAt > now).length,
      totalShareCount: file.shares.length,
    })),
  });
});

filesRouter.get("/:id", requireAuth, async (req, res) => {
  const fileId = String(req.params.id);
  const file = await prisma.fileObject.findFirst({
    where: { id: fileId, ownerId: req.user!.id },
    include: {
      aiScan: true,
      shares: {
        include: {
          recipient: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
      },
      auditLogs: {
        include: {
          actor: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      },
    },
  });

  if (!file) {
    res.status(404).json({ error: "File not found" });
    return;
  }

  const now = new Date();
  res.json({
    file: {
      ...sanitizeFileForOwner(file),
      shares: file.shares.map((s) => ({
        id: s.id,
        permission: s.permission,
        expiresAt: s.expiresAt,
        revokedAt: s.revokedAt,
        hasPassword: Boolean(s.passwordHash),
        accessCount: s.accessCount,
        lastAccessedAt: s.lastAccessedAt,
        createdAt: s.createdAt,
        recipient: s.recipient,
        status: s.revokedAt ? "REVOKED" : s.expiresAt <= now ? "EXPIRED" : "ACTIVE",
      })),
      auditLogs: file.auditLogs,
    },
  });
});

filesRouter.get("/:id/content", requireAuth, async (req, res) => {
  const fileId = String(req.params.id);
  const file = await prisma.fileObject.findFirst({
    where: { id: fileId, ownerId: req.user!.id },
  });

  if (!file) {
    res.status(404).json({ error: "File not found" });
    return;
  }

  const ciphertext = await fs.readFile(file.storagePath);
  const plain = decryptBuffer(
    ciphertext,
    {
      wrappedDek: file.wrappedDek,
      dekIv: file.dekIv,
      dekAuthTag: file.dekAuthTag,
      fileIv: file.fileIv,
      fileAuthTag: file.fileAuthTag,
    },
    env.fileMasterKeyBuffer
  );

  const mode = req.query.mode === "download" ? "download" : "view";
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("Content-Disposition", buildContentDisposition(mode, file.originalName));
  res.send(plain);
});

filesRouter.delete("/:id", requireAuth, async (req, res) => {
  const fileId = String(req.params.id);
  const file = await prisma.fileObject.findFirst({
    where: { id: fileId, ownerId: req.user!.id },
  });

  if (!file) {
    res.status(404).json({ error: "File not found" });
    return;
  }

  await prisma.fileObject.delete({ where: { id: file.id } });
  await fs.unlink(file.storagePath).catch(() => undefined);

  res.json({ ok: true });
});

function sanitizeFileForOwner<
  T extends {
    wrappedDek?: string;
    dekIv?: string;
    dekAuthTag?: string;
    fileIv?: string;
    fileAuthTag?: string;
    storagePath?: string;
  },
>(file: T) {
  const {
    wrappedDek: _w,
    dekIv: _di,
    dekAuthTag: _dt,
    fileIv: _fi,
    fileAuthTag: _ft,
    storagePath: _sp,
    ...safe
  } = file;
  return safe;
}
