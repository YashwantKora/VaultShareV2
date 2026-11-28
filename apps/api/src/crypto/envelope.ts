import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const DEK_BYTES = 32;
const IV_BYTES = 12;

export interface EnvelopeMetadata {
  wrappedDek: string;
  dekIv: string;
  dekAuthTag: string;
  fileIv: string;
  fileAuthTag: string;
  sha256: string;
}

export interface EncryptedPayload extends EnvelopeMetadata {
  ciphertext: Buffer;
}

/**
 * Encrypts a plaintext buffer using AES-256-GCM envelope encryption.
 * Each file receives a fresh 256-bit DEK and 96-bit IV; the DEK is wrapped by masterKey.
 */
export function encryptBuffer(plain: Buffer, masterKey: Buffer): EncryptedPayload {
  if (masterKey.length !== DEK_BYTES) {
    throw new Error("Master key must be exactly 32 bytes for AES-256-GCM");
  }

  const sha256 = crypto.createHash("sha256").update(plain).digest("hex");

  const dek = crypto.randomBytes(DEK_BYTES);
  const fileIv = crypto.randomBytes(IV_BYTES);
  const fileCipher = crypto.createCipheriv(ALGORITHM, dek, fileIv);
  const ciphertext = Buffer.concat([fileCipher.update(plain), fileCipher.final()]);
  const fileAuthTag = fileCipher.getAuthTag();

  const dekIv = crypto.randomBytes(IV_BYTES);
  const dekCipher = crypto.createCipheriv(ALGORITHM, masterKey, dekIv);
  const wrappedDek = Buffer.concat([dekCipher.update(dek), dekCipher.final()]);
  const dekAuthTag = dekCipher.getAuthTag();

  dek.fill(0);

  return {
    ciphertext,
    wrappedDek: wrappedDek.toString("base64"),
    dekIv: dekIv.toString("base64"),
    dekAuthTag: dekAuthTag.toString("base64"),
    fileIv: fileIv.toString("base64"),
    fileAuthTag: fileAuthTag.toString("base64"),
    sha256,
  };
}

/**
 * Unwraps the file DEK using masterKey and decrypts/verifies ciphertext with AES-256-GCM.
 * Throws if ciphertext, wrapped DEK, IV, or auth tags were tampered with.
 */
export function decryptBuffer(
  ciphertext: Buffer,
  meta: Omit<EnvelopeMetadata, "sha256">,
  masterKey: Buffer
): Buffer {
  if (masterKey.length !== DEK_BYTES) {
    throw new Error("Master key must be exactly 32 bytes for AES-256-GCM");
  }

  const dekDecipher = crypto.createDecipheriv(
    ALGORITHM,
    masterKey,
    Buffer.from(meta.dekIv, "base64")
  );
  dekDecipher.setAuthTag(Buffer.from(meta.dekAuthTag, "base64"));
  const dek = Buffer.concat([
    dekDecipher.update(Buffer.from(meta.wrappedDek, "base64")),
    dekDecipher.final(),
  ]);

  try {
    const fileDecipher = crypto.createDecipheriv(
      ALGORITHM,
      dek,
      Buffer.from(meta.fileIv, "base64")
    );
    fileDecipher.setAuthTag(Buffer.from(meta.fileAuthTag, "base64"));
    return Buffer.concat([fileDecipher.update(ciphertext), fileDecipher.final()]);
  } finally {
    dek.fill(0);
  }
}
