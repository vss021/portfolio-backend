import compression from "compression";
import cookieParser from "cookie-parser";
import express, { type Application } from "express";
import fileUpload from "express-fileupload";
import helmet from "helmet";
import os from "os";

import { env } from "@/config/env";
import { v1Router } from "@/http/v1.router";
import { registerAuditSubscriber } from "@/modules/audit";
import { errorHandler, notFoundHandler } from "@/shared/http/middleware/error-handler";
import { apiLimiter } from "@/shared/http/middleware/rate-limit";
import { requestContext } from "@/shared/http/middleware/request-context";
import { corsPolicy, sanitizeInput } from "@/shared/http/middleware/security";
import { cleanupTempFiles } from "@/shared/http/middleware/upload";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** Enough for a full project gallery batch (see MAX_GALLERY_IMAGES). */
const MAX_FILES_PER_REQUEST = 12;

/**
 * Builds the Express application. Pure composition, no I/O: the server
 * (main.ts) owns the database connection and process lifecycle, which lets
 * tests create the app directly.
 *
 * Middleware order is the request lifecycle; see docs/request-lifecycle.md.
 */
export const createApp = (): Application => {
  registerAuditSubscriber();

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);

  // 1. Correlation id + access log
  app.use(requestContext);

  // 1b. CORS before anything that can respond early (rate limits, errors, 404s)
  app.use(corsPolicy);

  // 2. Security headers (pure JSON API → strictest CSP)
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: "same-site" },
    }),
  );

  // 3. Parsing: small JSON bodies; large payloads arrive only as multipart files
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
  app.use(
    fileUpload({
      useTempFiles: true,
      tempFileDir: os.tmpdir(),
      limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_FILES_PER_REQUEST, fields: 30 },
      abortOnLimit: true,
      responseOnLimit: JSON.stringify({
        success: false,
        code: "PAYLOAD_TOO_LARGE",
        message: "File is too large (max 5 MB).",
      }),
      safeFileNames: true,
      preserveExtension: 4,
    }),
  );
  app.use(cleanupTempFiles);
  app.use(sanitizeInput);

  // 4. Routes (CORS, CSRF and tenant resolution are applied per route family)
  app.use("/api", apiLimiter);
  app.use("/api/v1", v1Router());

  // 5. Errors: always last
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
