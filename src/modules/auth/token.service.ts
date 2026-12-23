import jwt from "jsonwebtoken";

import { env } from "@/config/env";
import { type Role } from "@/shared/rbac";

const ISSUER = "portfolio-api";
const AUDIENCE = "portfolio-dashboard";

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  /** Server-side session id (session.model.ts). Absent only on tokens issued before sessions existed. */
  jti?: string;
  iat: number;
  exp: number;
}

const verifyOptions = { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] as jwt.Algorithm[] };

/** Signs and verifies session JWTs. Transport (cookie/header) lives in session-cookie.ts. */
export const tokenService = {
  sign(userId: string, role: Role, jti: string): string {
    return jwt.sign({ role }, env.JWT_SECRET_KEY, {
      subject: userId,
      jwtid: jti,
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithm: "HS256",
      expiresIn: env.JWT_EXPIRES as jwt.SignOptions["expiresIn"],
    });
  },

  /** Expiry of a token this service signed. */
  expiresAt(token: string): Date {
    const { exp } = jwt.decode(token) as { exp: number };
    return new Date(exp * 1000);
  },

  /** Throws on invalid or expired tokens. */
  verify(token: string): AccessTokenPayload {
    return jwt.verify(token, env.JWT_SECRET_KEY, verifyOptions) as AccessTokenPayload;
  },

  /** Verifies the signature but tolerates expiry (used by logout). Undefined for forged tokens. */
  verifyIgnoringExpiry(token: string): AccessTokenPayload | undefined {
    try {
      return jwt.verify(token, env.JWT_SECRET_KEY, {
        ...verifyOptions,
        ignoreExpiration: true,
      }) as AccessTokenPayload;
    } catch {
      return undefined;
    }
  },
};
