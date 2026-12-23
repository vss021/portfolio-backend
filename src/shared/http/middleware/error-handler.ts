import { type ErrorRequestHandler, type RequestHandler } from "express";
import mongoose from "mongoose";

import { env } from "@/config/env";
import { ApiError } from "@/shared/http/api-error";
import { logger } from "@/shared/infra/logger";

import { redactUrl } from "./request-context";

interface DriverError {
  code?: number;
  keyValue?: Record<string, unknown>;
  type?: string;
}

/** Maps known library errors to operational ApiErrors; everything else is a bug. */
const normalize = (err: unknown): ApiError => {
  if (err instanceof ApiError) return err;

  if (err instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return ApiError.validation(errors[0]?.message ?? "Validation failed.", errors);
  }
  if (err instanceof mongoose.Error.CastError) {
    return ApiError.validation(`Invalid value for "${err.path}".`);
  }
  if (typeof err === "object" && err !== null) {
    const e = err as DriverError;
    if (e.code === 11000) {
      const field = Object.keys(e.keyValue ?? {}).join(", ") || "field";
      return ApiError.conflict(`A record with this ${field} already exists.`);
    }
    if (e.type === "entity.parse.failed") return ApiError.badRequest("Malformed JSON body.");
    if (e.type === "entity.too.large") return new ApiError("PAYLOAD_TOO_LARGE", "Request body is too large.");
  }

  return ApiError.internal(err instanceof Error ? err.message : String(err));
};

/** Last middleware: the only place that turns errors into HTTP responses. */
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  const apiError = normalize(err);

  if (!apiError.isOperational) {
    logger.error(`${req.method} ${redactUrl(req.originalUrl)} – ${apiError.message}`, {
      requestId: req.id,
      stack: err instanceof Error ? err.stack : undefined,
    });
  }

  // Never leak internals of unexpected errors in production.
  const message =
    apiError.isOperational || !env.isProduction
      ? apiError.message
      : "Something went wrong. Please try again later.";

  res.status(apiError.statusCode).json({
    success: false,
    code: apiError.code,
    message,
    ...(apiError.errors && { errors: apiError.errors }),
    requestId: req.id,
    ...(!env.isProduction && !apiError.isOperational && err instanceof Error && { stack: err.stack }),
  });
};

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new ApiError("NOT_FOUND", `Route ${req.method} ${redactUrl(req.originalUrl)} not found.`));
};
