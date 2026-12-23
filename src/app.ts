import compression from "compression";
import cookieParser from "cookie-parser";
import express, { type Application } from "express";
import helmet from "helmet";

import { env } from "@/config/env";
import { v1Router } from "@/http/v1.router";
import { registerAuditSubscriber } from "@/modules/audit";
import { authenticate } from "@/modules/auth";
import { errorHandler, notFoundHandler } from "@/shared/http/middleware/error-handler";
import { apiLimiter } from "@/shared/http/middleware/rate-limit";
import { requestContext } from "@/shared/http/middleware/request-context";
import { corsPolicy, originGuard, sanitizeInput } from "@/shared/http/middleware/security";
import { multipartGate } from "@/shared/http/middleware/upload";

/**
 * Paths under /api/v1 that accept multipart uploads: the client content API
 * and the deprecated legacy content/profile writes. Everything else answers
 * 415 to multipart without reading the body.
 */
const UPLOAD_PATHS = [
  /^\/client\//,
  /^\/(project|projects|skill|skills|timeline|timelines|softwareapplication|software-applications)(\/|$)/,
  /^\/user\/(me\/profile\/update|update\/profile)\/?$/,
];
const acceptsUploads = (path: string) => UPLOAD_PATHS.some((re) => re.test(path));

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

  // 3. Parsing: small JSON bodies only. Multipart is parsed later, behind auth (step 5).
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
  app.use(sanitizeInput);

  // 4. Rate limiting, before any expensive work
  app.use("/api", apiLimiter);

  // 5. Uploads: only on upload paths, only once the origin is trusted and the
  //    session is valid; the parsed fields are then sanitized like JSON bodies.
  app.use(
    "/api/v1",
    multipartGate({ accepts: acceptsUploads, before: [originGuard, authenticate], after: [sanitizeInput] }),
  );

  // 6. Routes (CORS, CSRF and tenant resolution are applied per route family)
  app.use("/api/v1", v1Router());

  // 7. Errors: always last
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
