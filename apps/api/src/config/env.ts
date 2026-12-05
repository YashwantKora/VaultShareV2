import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, "../../../../.env");

dotenv.config({ path: rootEnvPath });
dotenv.config();

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  FILE_MASTER_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "FILE_MASTER_KEY must be a 64-character hex string (32 bytes)"),
  GEMINI_API_KEY: z.string().optional().default(""),
  BREVO_API_KEY: z.string().optional().default(""),
  BREVO_SENDER_EMAIL: z.string().optional().default(""),
  BREVO_SENDER_NAME: z.string().optional().default("VaultShare Security"),
  RESEND_API_KEY: z.string().optional().default(""),
  RESEND_FROM_EMAIL: z
    .string()
    .optional()
    .default("VaultShare Security <onboarding@resend.dev>"),
  STORAGE_DIR: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  throw new Error("Invalid environment configuration. Check your .env file.");
}

export const env = {
  ...parsed.data,
  hasGeminiKey: parsed.data.GEMINI_API_KEY.trim().length > 0,
  hasBrevoKey:
    parsed.data.BREVO_API_KEY.trim().length > 0 &&
    parsed.data.BREVO_SENDER_EMAIL.trim().length > 0,
  hasResendKey: parsed.data.RESEND_API_KEY.trim().length > 0,
  fileMasterKeyBuffer: Buffer.from(parsed.data.FILE_MASTER_KEY, "hex"),
  storageDir:
    parsed.data.STORAGE_DIR ||
    path.resolve(__dirname, "../../../storage"),
};
