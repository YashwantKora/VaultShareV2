import { Router } from "express";
import { z } from "zod";
import { GEMINI_MODEL } from "../ai/geminiClient.js";
import { askVaultAware, type VaultAwareContext } from "../ai/vaultAware.js";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/auth.js";

export const aiRouter = Router();

const chatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  previousInteractionId: z.string().optional(),
  fileId: z.string().uuid().optional(),
  shareId: z.string().uuid().optional(),
});

aiRouter.get("/status", requireAuth, (_req, res) => {
  res.json({
    geminiConfigured: env.hasGeminiKey,
    model: GEMINI_MODEL,
  });
});

aiRouter.post("/chat", requireAuth, async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid chat request" });
    return;
  }

  let context: VaultAwareContext | undefined;

  if (parsed.data.shareId) {
    const share = await prisma.share.findFirst({
      where: {
        id: parsed.data.shareId,
        OR: [{ ownerId: req.user!.id }, { recipientId: req.user!.id }],
      },
      include: {
        file: {
          select: {
            originalName: true,
            aiScan: { select: { riskLevel: true, findings: true } },
          },
        },
      },
    });

    if (share) {
      const findings = Array.isArray(share.file.aiScan?.findings)
        ? (share.file.aiScan?.findings as Array<{ label?: string }>)
            .map((f) => f.label ?? "")
            .filter(Boolean)
        : [];
      context = {
        fileName: share.file.originalName,
        riskLevel: share.file.aiScan?.riskLevel,
        findingLabels: findings,
        permission: share.permission,
        expiresAt: share.expiresAt.toISOString(),
        hasPassword: Boolean(share.passwordHash),
      };
    }
  } else if (parsed.data.fileId) {
    const file = await prisma.fileObject.findFirst({
      where: { id: parsed.data.fileId, ownerId: req.user!.id },
      select: {
        originalName: true,
        aiScan: { select: { riskLevel: true, findings: true } },
      },
    });
    if (file) {
      const findings = Array.isArray(file.aiScan?.findings)
        ? (file.aiScan?.findings as Array<{ label?: string }>)
            .map((f) => f.label ?? "")
            .filter(Boolean)
        : [];
      context = {
        fileName: file.originalName,
        riskLevel: file.aiScan?.riskLevel,
        findingLabels: findings,
      };
    }
  }

  const result = await askVaultAware({
    message: parsed.data.message,
    previousInteractionId: parsed.data.previousInteractionId,
    context,
  });

  res.json(result);
});
