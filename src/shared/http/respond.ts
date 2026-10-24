import { type Response } from "express";

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface SuccessBody<T = unknown> {
  success: true;
  message?: string;
  data?: T;
  meta?: PaginationMeta;
}

/**
 * The single success envelope: `{ success: true, message?, data?, meta? }`.
 * (Legacy response shapes are produced by an adapter in http/legacy, not here.)
 */
export const respond = <T>(
  res: Response,
  status: number,
  body: { message?: string; data?: T; meta?: PaginationMeta } = {},
): void => {
  const payload: SuccessBody<T> = { success: true, ...body };
  res.status(status).json(payload);
};
