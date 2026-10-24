import { type NextFunction, type Request, type Response } from "express";

import { userService } from "@/modules/users";
import { ApiError, asyncHandler } from "@/shared/http";

import { sessionCookie } from "./session-cookie";
import { tokenService } from "./token.service";

/**
 * Verifies the session and attaches `req.user = { id, role, tenantId? }`.
 * Role and tenant are read from the database (not the token), so demotions
 * and suspensions apply immediately; password changes revoke older tokens.
 */
export const authenticate = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const token = sessionCookie.read(req);
  if (!token) throw ApiError.unauthenticated();

  let payload;
  try {
    payload = tokenService.verify(token);
  } catch {
    throw ApiError.unauthenticated("Invalid or expired session. Please log in again.");
  }

  const user = await userService.findAuthState(payload.sub);
  if (!user || user.isActive === false) {
    throw ApiError.unauthenticated("Account no longer exists or is disabled.");
  }
  if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime()) {
    throw ApiError.unauthenticated("Password was changed recently. Please log in again.");
  }

  req.user = {
    id: String(user._id),
    role: user.role,
    ...(user.tenantId && { tenantId: String(user.tenantId) }),
  };
  next();
});

/** Attaches `req.user` when a valid session exists; never fails. (Legacy read paths only.) */
export const optionalAuthenticate = (req: Request, res: Response, next: NextFunction): void => {
  if (!sessionCookie.read(req)) {
    next();
    return;
  }
  authenticate(req, res, (err?: unknown) => {
    if (err) delete req.user;
    next();
  });
};
