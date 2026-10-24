import { CookieOptions, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { Role } from "../constants/roles";

export const AUTH_COOKIE = "token";

const ISSUER = "portfolio-api";
const AUDIENCE = "portfolio-dashboard";

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  iat: number;
  exp: number;
}

// Must be identical for set and clear, otherwise browsers keep the old cookie.
const baseCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.isProduction || env.COOKIE_SAME_SITE === "none",
  sameSite: env.COOKIE_SAME_SITE,
  path: "/",
});

export const tokenService = {
  sign(userId: string, role: Role): string {
    return jwt.sign({ role }, env.JWT_SECRET_KEY, {
      subject: userId,
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithm: "HS256",
      expiresIn: env.JWT_EXPIRES as jwt.SignOptions["expiresIn"],
    });
  },

  /** Throws on invalid/expired tokens. */
  verify(token: string): AccessTokenPayload {
    return jwt.verify(token, env.JWT_SECRET_KEY, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ["HS256"],
    }) as AccessTokenPayload;
  },

  setAuthCookie(res: Response, token: string): void {
    res.cookie(AUTH_COOKIE, token, {
      ...baseCookieOptions(),
      maxAge: env.COOKIE_EXPIRE * 24 * 60 * 60 * 1000,
    });
  },

  clearAuthCookie(res: Response): void {
    res.clearCookie(AUTH_COOKIE, baseCookieOptions());
  },
};
