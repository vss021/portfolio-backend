import { type CookieOptions, type Request, type Response } from "express";

import { env } from "@/config/env";

export const AUTH_COOKIE = "token";

// Must be identical for set and clear, or browsers keep the old cookie.
const baseOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.isProduction || env.COOKIE_SAME_SITE === "none",
  sameSite: env.COOKIE_SAME_SITE,
  path: "/",
});

/** HTTP transport for session tokens: httpOnly cookie, or `Authorization: Bearer` for API clients. */
export const sessionCookie = {
  set(res: Response, token: string): void {
    res.cookie(AUTH_COOKIE, token, { ...baseOptions(), maxAge: env.COOKIE_EXPIRE * 24 * 60 * 60 * 1000 });
  },

  clear(res: Response): void {
    res.clearCookie(AUTH_COOKIE, baseOptions());
  },

  read(req: Request): string | undefined {
    const fromCookie = (req.cookies as Record<string, string | undefined>)[AUTH_COOKIE];
    if (fromCookie) return fromCookie;
    const header = req.headers.authorization;
    return header?.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
  },
};
