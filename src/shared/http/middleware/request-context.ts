import { randomUUID } from "crypto";
import { type NextFunction, type Request, type Response } from "express";

import { logger } from "@/shared/infra/logger";

const VALID_REQUEST_ID = /^[\w-]{1,64}$/;

/**
 * First middleware of every request: assigns a correlation id (reusing a
 * well-formed incoming `X-Request-Id`), echoes it, and logs one line with
 * status and latency when the response finishes.
 */
export const requestContext = (req: Request, res: Response, next: NextFunction): void => {
  const incoming = req.headers["x-request-id"];
  req.id = typeof incoming === "string" && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader("X-Request-Id", req.id);

  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "http";
    logger.log(level, `${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`, {
      requestId: req.id,
      userId: req.user?.id,
      tenantId: req.tenantContext?.tenantId,
    });
  });
  next();
};
