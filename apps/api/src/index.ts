import fs from "node:fs/promises";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./db/prisma.js";

async function main() {
  await fs.mkdir(env.storageDir, { recursive: true });
  await prisma.$connect();

  const app = createApp();
  app.listen(env.PORT, () => {
    console.log(`VaultShare API running on http://localhost:${env.PORT}`);
    console.log(
      `Gemini AI mode: ${
        env.hasGeminiKey
          ? "ENABLED (gemini-3.8-flash)"
          : "LOCAL FALLBACK (add GEMINI_API_KEY in .env to enable)"
      }`
    );
  });
}

main().catch((err) => {
  console.error("Failed to start VaultShare API:", err);
  process.exit(1);
});
