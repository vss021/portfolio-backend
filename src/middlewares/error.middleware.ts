import { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import { env } from "../config/env";
import { ApiError } from "../utils/ApiError";
import { logger } from "../utils/logger";

/** Maps known library errors to operational ApiErrors. */
const normalize = (err: unknown): ApiError => {
  if (err instanceof ApiError) return err;

  if (err instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return ApiError.badRequest(errors[0]?.message ?? "Validation failed.", errors);
  }
  if (err instanceof mongoose.Error.CastError) {
    return ApiError.badRequest(`Invalid value for "${err.path}".`);
  }
  if (typeof err === "object" && err !== null) {
    const e = err as { code?: number; keyValue?: Record<string, unknown>; type?: string; status?: number };
    if (e.code === 11000) {
      const field = Object.keys(e.keyValue ?? {}).join(", ") || "field";
      return ApiError.conflict(`A record with this ${field} already exists.`);
    }
    // body-parser errors (malformed JSON, payload too large)
    if (e.type === "entity.parse.failed") return ApiError.badRequest("Malformed JSON body.");
    if (e.type === "entity.too.large") return new ApiError("Request body is too large.", 413);
  }

  const message = err instanceof Error ? err.message : String(err);
  return new ApiError(message, 500, undefined, false);
};

export const errorMiddleware: ErrorRequestHandler = (err, req, res, _next) => {
  const apiError = normalize(err);

  if (!apiError.isOperational || apiError.statusCode >= 500) {
    logger.error(`[${req.id}] ${req.method} ${req.originalUrl} – ${apiError.message}`, {
      stack: err instanceof Error ? err.stack : undefined,
      requestId: req.id,
    });
  }

  // Never leak internals of unexpected errors in production.
  const message =
    apiError.isOperational || !env.isProduction ? apiError.message : "Something went wrong. Please try again later.";

  res.status(apiError.statusCode).json({
    success: false,
    message,
    ...(apiError.errors ? { errors: apiError.errors } : {}),
    requestId: req.id,
    ...(!env.isProduction && !apiError.isOperational ? { stack: (err as Error)?.stack } : {}),
  });
};

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new ApiError(`Route ${req.method} ${req.originalUrl} not found.`, 404));
};
