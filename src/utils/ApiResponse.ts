import { Response } from "express";

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

interface Payload {
  message?: string;
  data?: unknown;
  meta?: PaginationMeta;
  /** Key used by the legacy (pre-v1-namespace) response shape, e.g. "projects". */
  legacyKey?: string;
}

/**
 * Success envelope.
 *  - New namespaces (/auth, /public, /client, /admin): `{ success, message?, data, meta? }`
 *  - Legacy aliases (`res.locals.legacy`): `{ success, message?, <legacyKey>: data, meta? }`
 *    so the existing dashboard keeps working until it migrates (plan §1.3-G).
 */
export const respond = (res: Response, statusCode: number, { message, data, meta, legacyKey }: Payload = {}): void => {
  const body: Record<string, unknown> = { success: true };
  if (message) body.message = message;
  if (data !== undefined) {
    if (res.locals.legacy && legacyKey) body[legacyKey] = data;
    else body.data = data;
  }
  if (meta) body.meta = meta;
  res.status(statusCode).json(body);
};
