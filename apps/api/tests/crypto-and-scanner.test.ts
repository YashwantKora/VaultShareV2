import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptBuffer, encryptBuffer } from "../src/crypto/envelope.js";
import { hashSecret, verifySecret } from "../src/crypto/passwords.js";
import { runDeterministicScan } from "../src/ai/localScanner.js";
import { verifyMagicBytes } from "../src/utils/fileTypes.js";

describe("AES-256-GCM Envelope Encryption", () => {
  const masterKey = crypto.randomBytes(32);

  it("encrypts and decrypts arbitrary binary buffers cleanly", () => {
    const original = Buffer.from("VaultShare secret academic payload 12345!", "utf8");
    const encrypted = encryptBuffer(original, masterKey);

    expect(encrypted.ciphertext.equals(original)).toBe(false);
    expect(encrypted.sha256).toHaveLength(64);

    const decrypted = decryptBuffer(encrypted.ciphertext, encrypted, masterKey);
    expect(decrypted.equals(original)).toBe(true);
  });

  it("detects ciphertext tampering via GCM auth tag verification", () => {
    const original = Buffer.from("Integrity check content", "utf8");
    const encrypted = encryptBuffer(original, masterKey);

    const tampered = Buffer.from(encrypted.ciphertext);
    tampered[0] = tampered[0] ^ 0xff;

    expect(() => decryptBuffer(tampered, encrypted, masterKey)).toThrow();
  });

  it("fails decryption if wrapped DEK is unwrapped with wrong master key", () => {
    const original = Buffer.from("Wrong key test", "utf8");
    const encrypted = encryptBuffer(original, masterKey);
    const wrongMasterKey = crypto.randomBytes(32);

    expect(() => decryptBuffer(encrypted.ciphertext, encrypted, wrongMasterKey)).toThrow();
  });
});

describe("Argon2id Secret Hashing", () => {
  it("hashes and verifies passwords with unique salts", async () => {
    const hash1 = await hashSecret("CorrectHorseBatteryStaple!");
    const hash2 = await hashSecret("CorrectHorseBatteryStaple!");

    expect(hash1).toMatch(/^\$argon2id\$/);
    expect(hash1).not.toBe(hash2);
    expect(await verifySecret(hash1, "CorrectHorseBatteryStaple!")).toBe(true);
    expect(await verifySecret(hash1, "WrongPassword")).toBe(false);
  });
});

describe("VaultScan Deterministic Scanner", () => {
  it("detects API keys, emails, and private keys while redacting samples", () => {
    const sample = `
      Contact: alice.morgan@university.edu
      API_KEY=sk-proj-abc1234567890XYZ987654321
      -----BEGIN RSA PRIVATE KEY-----
    `;
    const report = runDeterministicScan(sample, "secrets.txt", false);

    expect(report.riskLevel).toBe("CRITICAL");
    expect(report.recommendedPermission).toBe("VIEW");
    expect(report.recommendedExpiryHours).toBe(6);
    expect(report.scanMode).toBe("local-deterministic");
    expect(report.findings.length).toBeGreaterThanOrEqual(3);

    const joinedSamples = report.findings.map((f) => f.redactedSample).join(" ");
    expect(joinedSamples).not.toContain("sk-proj-abc1234567890XYZ987654321");
    expect(joinedSamples).toContain("***");
  });

  it("returns LOW risk and DOWNLOAD default for benign content", () => {
    const report = runDeterministicScan("Lecture notes on distributed systems.", "notes.txt", false);
    expect(report.riskLevel).toBe("LOW");
    expect(report.recommendedPermission).toBe("DOWNLOAD");
    expect(report.findings).toHaveLength(0);
  });
});

describe("File Magic-Byte Validation", () => {
  it("accepts valid PDF and PNG signatures and rejects disguised binaries", () => {
    expect(verifyMagicBytes(Buffer.from("%PDF-1.7\n...", "ascii"), ".pdf")).toBe(true);
    expect(verifyMagicBytes(Buffer.from("MZ\x90\x00exe-payload", "binary"), ".pdf")).toBe(false);

    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(verifyMagicBytes(pngHeader, ".png")).toBe(true);
    expect(verifyMagicBytes(Buffer.from("<script>alert(1)</script>"), ".png")).toBe(false);

    expect(verifyMagicBytes(Buffer.from("hello world", "utf8"), ".txt")).toBe(true);
    expect(verifyMagicBytes(Buffer.from([0x4d, 0x5a, 0x00, 0x01]), ".txt")).toBe(false);
  });
});
