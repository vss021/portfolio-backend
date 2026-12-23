import { randomUUID } from "crypto";
import { type NextFunction, type Request, type Response } from "express";

import { logger } from "@/shared/infra/logger";

const VALID_REQUEST_ID = /^[\w-]{1,64}$/;

/**
 * Path segments that are bearer secrets (whoever holds the URL can act on it)
 * and must never reach the logs. Each pattern captures the prefix to keep.
 */
const SECRET_PATH_SEGMENTS: RegExp[] = [
  /(\/auth\/password\/reset\/)[^/?#]+/i,
  /(\/user\/password\/reset\/)[^/?#]+/i,
  /(\/public\/invitations\/)[^/?#]+/i,
];
const SECRET_QUERY_KEYS = /([?&](?:token|key|password)=)[^&#]*/gi;

/** URL safe to log: secret path segments and secret-looking query values are replaced. */
export const redactUrl = (url: string): string =>
  SECRET_PATH_SEGMENTS.reduce((u, re) => u.replace(re, "$1[redacted]"), url).replace(
    SECRET_QUERY_KEYS,
    "$1[redacted]",
  );

/**
 * First middleware of every request: assigns a correlation id (reusing a
 * well-formed incoming `X-Request-Id`), echoes it, and logs one line with
 * status and latency when the response finishes (URL secrets redacted).
 */
export const requestContext = (req: Request, res: Response, next: NextFunction): void => {
  const incoming = req.headers["x-request-id"];
  req.id = typeof incoming === "string" && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader("X-Request-Id", req.id);

  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "http";
    logger.log(level, `${req.method} ${redactUrl(req.originalUrl)} ${res.statusCode} ${ms.toFixed(1)}ms`, {
      requestId: req.id,
      userId: req.user?.id,
      tenantId: req.tenantContext?.tenantId,
    });
  });
  next();
};
