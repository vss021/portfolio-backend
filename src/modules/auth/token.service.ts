import jwt from "jsonwebtoken";

import { env } from "@/config/env";
import { type Role } from "@/shared/rbac";

const ISSUER = "portfolio-api";
const AUDIENCE = "portfolio-dashboard";

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  iat: number;
  exp: number;
}

/** Signs and verifies session JWTs. Transport (cookie/header) lives in session-cookie.ts. */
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

  /** Throws on invalid or expired tokens. */
  verify(token: string): AccessTokenPayload {
    return jwt.verify(token, env.JWT_SECRET_KEY, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ["HS256"],
    }) as AccessTokenPayload;
  },
};
