import { type NextFunction, type Request, type Response } from "express";

export interface LegacyKeys {
  /** Key for array payloads, e.g. "projects". */
  list?: string;
  /** Key for single-object payloads, e.g. "project". */
  item?: string;
}

/**
 * Response adapter for deprecated routes. Controllers always produce the
 * current envelope `{ success, data, meta }`; this rewrites it to the
 * pre-v1 shape the old dashboard reads (`{ success, projects, meta }`), so
 * no controller contains legacy branches.
 */
export const legacyShape =
  (keys: LegacyKeys = {}) =>
  (_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader("Deprecation", "true");
    const json = res.json.bind(res);

    res.json = (body: unknown) => {
      if (
        typeof body === "object" &&
        body !== null &&
        "data" in body &&
        (body as { success?: unknown }).success === true
      ) {
        const { data, ...rest } = body as { data: unknown } & Record<string, unknown>;
        const key = Array.isArray(data) ? keys.list : keys.item;
        if (key) return json({ ...rest, [key]: data });
      }
      return json(body);
    };
    next();
  };
