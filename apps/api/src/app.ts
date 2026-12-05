import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import multer from "multer";
import { env } from "./config/env.js";
import { aiRouter } from "./routes/ai.routes.js";
import { authRouter } from "./routes/auth.routes.js";
import { filesRouter } from "./routes/files.routes.js";
import { sharesRouter } from "./routes/shares.routes.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );
  const configuredOrigins = env.CLIENT_ORIGIN.split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/$/, "");
        const isDevLocal =
          env.NODE_ENV !== "production" &&
          (normalized.startsWith("http://localhost:") ||
            normalized.startsWith("http://127.0.0.1:"));

        const isAllowed =
          configuredOrigins.includes(normalized) ||
          configuredOrigins.includes("*") ||
          isDevLocal;

        if (isAllowed) {
          return callback(null, true);
        }
        return callback(new Error(`CORS blocked for origin: ${origin}`));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      geminiConfigured: env.hasGeminiKey,
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/files", filesRouter);
  app.use("/api/shares", sharesRouter);
  app.use("/api/ai", aiRouter);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({ error: "File exceeds the 20 MB upload limit" });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }

    if (err instanceof Error && err.message.startsWith("CORS blocked")) {
      res.status(403).json({ error: err.message });
      return;
    }

    console.error("Unhandled API error:", err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
