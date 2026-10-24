import { type NextFunction, type Request, type Response } from "express";
import { type z } from "zod";

import { ApiError, type FieldError } from "@/shared/http/api-error";

export interface RequestSchemas {
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
}

const PARTS = ["params", "query", "body"] as const;

/**
 * Validates and REPLACES req.params/query/body with the parsed output, so
 * handlers only ever see trimmed, coerced, whitelisted data. Unknown keys are
 * stripped, which is what blocks mass assignment (`role`, `tenantId`, …).
 */
export const validate =
  (schemas: RequestSchemas) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const errors: FieldError[] = [];

    for (const part of PARTS) {
      const schema = schemas[part];
      if (!schema) continue;

      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        (req as unknown as Record<string, unknown>)[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          errors.push({ field: [part, ...issue.path.map(String)].join("."), message: issue.message });
        }
      }
    }

    const [first] = errors;
    next(first ? ApiError.validation(first.message, errors) : undefined);
  };
