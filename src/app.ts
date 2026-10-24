import os from "os";
import compression from "compression";
import cookieParser from "cookie-parser";
import express, { Application } from "express";
import fileUpload from "express-fileupload";
import helmet from "helmet";
import { env } from "./config/env";
import { errorMiddleware, notFoundHandler } from "./middlewares/error.middleware";
import { apiLimiter } from "./middlewares/rateLimit.middleware";
import { requestLogger } from "./middlewares/requestLogger.middleware";
import { sanitizeInput } from "./middlewares/security.middleware";
import { cleanupTempFiles } from "./middlewares/upload.middleware";
import apiRoutes from "./routes";

export const createApp = (): Application => {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);

  // ── Observability ─────────────────────────────────────────────────────────
  app.use(requestLogger);

  // ── Security headers ───────────────────────────────────────────────
  // Pure JSON API: no HTML is served, so the strictest CSP is safe.
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: "same-site" },
    })
  );
  // CORS is applied per route family (see routes/index.ts).

  // ── Parsing ───────────────────────────────────────────────────────────────
  // JSON bodies are small; large payloads only come in as multipart files.
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
  app.use(
    fileUpload({
      useTempFiles: true,
      tempFileDir: os.tmpdir(),
      limits: { fileSize: 5 * 1024 * 1024, files: 2, fields: 30 },
      abortOnLimit: true,
      responseOnLimit: JSON.stringify({ success: false, message: "File is too large (max 5 MB)." }),
      safeFileNames: true,
      preserveExtension: 4,
    })
  );
  app.use(cleanupTempFiles);
  app.use(sanitizeInput);

  // ── Routes ────────────────────────────────────────────────────────────────
  app.use("/api", apiLimiter);
  app.use("/api/v1", apiRoutes);

  app.use(notFoundHandler);
  app.use(errorMiddleware);

  return app;
};
