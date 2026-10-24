import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { ApiError } from "../utils/ApiError";

interface RequestSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

/**
 * Validates and *replaces* req.body/query/params with the parsed output, so
 * handlers only ever see trimmed, coerced, whitelisted data (unknown keys are
 * stripped – this is what blocks mass-assignment such as `role=super_admin`).
 */
export const validate =
  (schemas: RequestSchemas) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const errors: { field: string; message: string }[] = [];

    for (const key of ["params", "query", "body"] as const) {
      const schema = schemas[key];
      if (!schema) continue;

      const result = schema.safeParse(req[key] ?? {});
      if (result.success) {
        (req as unknown as Record<string, unknown>)[key] = result.data;
      } else {
        for (const issue of result.error.issues) {
          errors.push({ field: [key, ...issue.path].join("."), message: issue.message });
        }
      }
    }

    if (errors.length) {
      return next(ApiError.badRequest(errors[0]!.message, errors));
    }
    next();
  };
