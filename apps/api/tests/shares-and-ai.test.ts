import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { PassThrough } from "node:stream";
import type { Express } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { signAccessToken, signShareUnlockToken } from "../src/auth/tokens.js";
import { env } from "../src/config/env.js";
import { encryptBuffer } from "../src/crypto/envelope.js";
import { hashSecret, verifySecret } from "../src/crypto/passwords.js";
import { sendPasswordResetOtpEmail } from "../src/services/email.js";

const mockState = vi.hoisted(() => ({
  share: null as Record<string, unknown> | null,
  user: null as { id: string; email: string; name: string; passwordHash: string } | null,
  otpRecord: null as {
    id: string;
    userId: string;
    otpHash: string;
    attempts: number;
    expiresAt: Date;
    usedAt: Date | null;
  } | null,
  refreshRevokedAll: false,
  lastSentOtp: null as { to: string; otp: string } | null,
}));

vi.mock("../src/services/email.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/email.js")>();
  return {
    ...actual,
    sendPasswordResetOtpEmail: vi.fn(async (params: { to: string; name: string; otp: string }) => {
      mockState.lastSentOtp = { to: params.to, otp: params.otp };
      return { delivered: true, mode: "dev-console" as const };
    }),
  };
});

vi.mock("../src/db/prisma.js", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { email?: string } }) => {
        if (mockState.user && where.email === mockState.user.email) {
          return mockState.user;
        }
        return null;
      }),
      update: vi.fn(async ({ data }: { data: { passwordHash: string } }) => {
        if (mockState.user) {
          mockState.user.passwordHash = data.passwordHash;
        }
        return mockState.user;
      }),
    },
    passwordResetOtp: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async ({ data }: { data: { userId: string; otpHash: string; expiresAt: Date } }) => {
        mockState.otpRecord = {
          id: "otp-1",
          userId: data.userId,
          otpHash: data.otpHash,
          attempts: 0,
          expiresAt: data.expiresAt,
          usedAt: null,
        };
        return mockState.otpRecord;
      }),
      findFirst: vi.fn(async () => {
        const rec = mockState.otpRecord;
        if (!rec || rec.usedAt || rec.expiresAt <= new Date()) return null;
        return rec;
      }),
      update: vi.fn(async ({ data }: { data: { attempts?: number; usedAt?: Date } }) => {
        if (mockState.otpRecord) {
          if (typeof data.attempts === "number") mockState.otpRecord.attempts = data.attempts;
          if (data.usedAt) mockState.otpRecord.usedAt = data.usedAt;
        }
        return mockState.otpRecord;
      }),
    },
    refreshToken: {
      updateMany: vi.fn(async () => {
        mockState.refreshRevokedAll = true;
        return { count: 1 };
      }),
    },
    share: {
      findUnique: vi.fn(async () => mockState.share),
      update: vi.fn(async () => ({})),
    },
    auditLog: {
      create: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(async (ops: Array<Promise<unknown>>) => Promise.all(ops)),
  },
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    default: {
      ...actual,
      readFile: vi.fn(async () => (mockState.share as { __ciphertext?: Buffer }).__ciphertext),
    },
  };
});

/** Dispatches an HTTP request directly through Express without binding a TCP port. */
async function injectRequest(
  app: Express,
  opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
  }
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; text: string; json: Record<string, unknown> }> {
  const socket = new PassThrough() as unknown as Socket & { remoteAddress?: string };
  socket.remoteAddress = "127.0.0.1";
  const req = new IncomingMessage(socket);
  req.method = opts.method;
  req.url = opts.url;

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(opts.headers ?? {})) {
    headers[k.toLowerCase()] = v;
  }

  let payload: Buffer | null = null;
  if (opts.body !== undefined) {
    payload = Buffer.from(JSON.stringify(opts.body), "utf8");
    headers["content-type"] = "application/json";
    headers["content-length"] = String(payload.length);
  }
  req.headers = headers;

  const res = new ServerResponse(req);
  const chunks: Buffer[] = [];
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  res.write = ((chunk: unknown, ...rest: unknown[]) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    return (origWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof res.write;

  return new Promise((resolve, reject) => {
    res.end = ((chunk?: unknown, ...rest: unknown[]) => {
      if (chunk && typeof chunk !== "function") {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const result = (origEnd as (...args: unknown[]) => ServerResponse)(chunk, ...rest);
      const text = Buffer.concat(chunks).toString("utf8");
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        json = {};
      }
      resolve({
        status: res.statusCode,
        headers: res.getHeaders() as Record<string, string | string[] | undefined>,
        text,
        json,
      });
      return result;
    }) as typeof res.end;

    res.on("error", reject);
    app(req, res);

    if (payload) req.push(payload);
    req.push(null);
  });
}

describe("Share Access Enforcement, Security Hardening & VaultAware", () => {
  const app = createApp();
  const recipientId = "11111111-1111-4111-8111-111111111111";
  const strangerId = "22222222-2222-4222-8222-222222222222";
  const shareId = "33333333-3333-4333-8333-333333333333";

  const recipientToken = signAccessToken({
    id: recipientId,
    email: "bob@university.edu",
    name: "Bob",
  });
  const strangerToken = signAccessToken({
    id: strangerId,
    email: "eve@university.edu",
    name: "Eve",
  });

  beforeEach(async () => {
    const plain = Buffer.from("Confidential syllabus", "utf8");
    const enc = encryptBuffer(plain, env.fileMasterKeyBuffer);
    mockState.refreshRevokedAll = false;
    mockState.otpRecord = null;
    mockState.lastSentOtp = null;
    mockState.user = {
      id: recipientId,
      email: "bob@university.edu",
      name: "Bob",
      passwordHash: await hashSecret("OldPassword123"),
    };
    mockState.share = {
      id: shareId,
      fileId: "44444444-4444-4444-8444-444444444444",
      ownerId: "55555555-5555-4555-8555-555555555555",
      recipientId,
      permission: "VIEW",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      revokedAt: null,
      passwordHash: null,
      __ciphertext: enc.ciphertext,
      file: {
        id: "44444444-4444-4444-8444-444444444444",
        originalName: "syllabus.txt",
        mimeType: "text/plain",
        storagePath: "/virtual/syllabus.enc",
        wrappedDek: enc.wrappedDek,
        dekIv: enc.dekIv,
        dekAuthTag: enc.dekAuthTag,
        fileIv: enc.fileIv,
        fileAuthTag: enc.fileAuthTag,
      },
    };
  });

  it("allows registered recipient to view inline with CSP sandbox and blocks download on VIEW-only share", async () => {
    const viewRes = await injectRequest(app, {
      method: "GET",
      url: `/api/shares/${shareId}/content?mode=view`,
      headers: { Authorization: `Bearer ${recipientToken}` },
    });
    expect(viewRes.status).toBe(200);
    expect(viewRes.text).toBe("Confidential syllabus");
    expect(String(viewRes.headers["content-disposition"])).toContain("inline");
    expect(String(viewRes.headers["content-security-policy"])).toContain("sandbox");

    const dlRes = await injectRequest(app, {
      method: "GET",
      url: `/api/shares/${shareId}/content?mode=download`,
      headers: { Authorization: `Bearer ${recipientToken}` },
    });
    expect(dlRes.status).toBe(403);
  });

  it("blocks unauthorized users from accessing another user's share", async () => {
    const res = await injectRequest(app, {
      method: "GET",
      url: `/api/shares/${shareId}/content?mode=view`,
      headers: { Authorization: `Bearer ${strangerToken}` },
    });
    expect(res.status).toBe(403);
  });

  it("blocks revoked and expired shares immediately", async () => {
    mockState.share!.revokedAt = new Date();
    const revokedRes = await injectRequest(app, {
      method: "GET",
      url: `/api/shares/${shareId}/content?mode=view`,
      headers: { Authorization: `Bearer ${recipientToken}` },
    });
    expect(revokedRes.status).toBe(403);

    mockState.share!.revokedAt = null;
    mockState.share!.expiresAt = new Date(Date.now() - 60_000);
    const expiredRes = await injectRequest(app, {
      method: "GET",
      url: `/api/shares/${shareId}/content?mode=view`,
      headers: { Authorization: `Bearer ${recipientToken}` },
    });
    expect(expiredRes.status).toBe(410);
  });

  it("enforces share password lock and unlock flow", async () => {
    mockState.share!.passwordHash = await hashSecret("VaultPIN99");

    const lockedRes = await injectRequest(app, {
      method: "GET",
      url: `/api/shares/${shareId}/content?mode=view`,
      headers: { Authorization: `Bearer ${recipientToken}` },
    });
    expect(lockedRes.status).toBe(423);

    const unlockRes = await injectRequest(app, {
      method: "POST",
      url: `/api/shares/${shareId}/unlock`,
      headers: { Authorization: `Bearer ${recipientToken}` },
      body: { password: "VaultPIN99" },
    });
    expect(unlockRes.status).toBe(200);

    const token =
      (unlockRes.json.unlockToken as string | undefined) ||
      signShareUnlockToken(shareId, recipientId);
    const unlockedRes = await injectRequest(app, {
      method: "GET",
      url: `/api/shares/${shareId}/content?mode=view`,
      headers: {
        Authorization: `Bearer ${recipientToken}`,
        "X-Share-Unlock": token,
      },
    });
    expect(unlockedRes.status).toBe(200);
    expect(unlockedRes.text).toBe("Confidential syllabus");
  });

  it("does not expose /api/users/search registered user directory", async () => {
    const res = await injectRequest(app, {
      method: "GET",
      url: "/api/users/search?q=",
      headers: { Authorization: `Bearer ${recipientToken}` },
    });
    expect(res.status).toBe(404);
  });

  it("handles forgot-password without user enumeration and resets password with valid OTP", async () => {
    const unknownRes = await injectRequest(app, {
      method: "POST",
      url: "/api/auth/forgot-password",
      body: { email: "nonexistent@university.edu" },
    });
    expect(unknownRes.status).toBe(200);
    expect(mockState.lastSentOtp).toBeNull();

    const knownRes = await injectRequest(app, {
      method: "POST",
      url: "/api/auth/forgot-password",
      body: { email: "bob@university.edu" },
    });
    expect(knownRes.status).toBe(200);
    expect(knownRes.json.message).toBe(unknownRes.json.message);
    expect(mockState.lastSentOtp).not.toBeNull();
    expect(mockState.lastSentOtp!.otp).toMatch(/^\d{6}$/);
    expect(sendPasswordResetOtpEmail).toHaveBeenCalledTimes(1);
    const otp = mockState.lastSentOtp!.otp;

    const badOtpRes = await injectRequest(app, {
      method: "POST",
      url: "/api/auth/reset-password",
      body: { email: "bob@university.edu", otp: "000000", newPassword: "NewPassword123!" },
    });
    expect(badOtpRes.status).toBe(400);
    expect(mockState.otpRecord?.attempts).toBe(1);

    const resetRes = await injectRequest(app, {
      method: "POST",
      url: "/api/auth/reset-password",
      body: { email: "bob@university.edu", otp, newPassword: "NewPassword123!" },
    });
    expect(resetRes.status).toBe(200);
    expect(mockState.refreshRevokedAll).toBe(true);
    expect(await verifySecret(mockState.user!.passwordHash, "NewPassword123!")).toBe(true);
    expect(mockState.otpRecord?.usedAt).not.toBeNull();
  });

  it("provides VaultAware offline security guidance when GEMINI_API_KEY is unset", async () => {
    const chatRes = await injectRequest(app, {
      method: "POST",
      url: "/api/ai/chat",
      headers: { Authorization: `Bearer ${recipientToken}` },
      body: { message: "Why should I use View-Only?" },
    });
    expect(chatRes.status).toBe(200);
    expect(chatRes.json.mode).toBe("offline-guide");
    expect(String(chatRes.json.reply)).toContain("View-Only");
  });
});
