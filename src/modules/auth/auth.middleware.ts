import { type NextFunction, type Request, type Response } from "express";

import { userService } from "@/modules/users";
import { ApiError, asyncHandler } from "@/shared/http";

import { sessionService } from "./session.service";
import { sessionCookie } from "./session-cookie";
import { tokenService } from "./token.service";

const SESSION_ENDED = "Your session has ended. Please sign in again.";

/**
 * Verifies the session and attaches `req.user = { id, role, tenantId?, sessionId }`.
 *  - the JWT must carry a `jti` whose server-side session is live (logout and
 *    "sign out everywhere" revoke immediately; pre-session tokens are rejected once)
 *  - role and tenant are read from the database (not the token), so demotions
 *    and suspensions apply immediately; password changes revoke older tokens.
 * Idempotent within a request (the multipart gate may authenticate first).
 */
export const authenticate = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  if (req.user && res.locals.authenticated === true) return next();

  const token = sessionCookie.read(req);
  if (!token) throw ApiError.unauthenticated();

  let payload;
  try {
    payload = tokenService.verify(token);
  } catch {
    throw ApiError.unauthenticated("Invalid or expired session. Please log in again.");
  }
  if (!payload.jti) throw ApiError.unauthenticated(SESSION_ENDED);

  const user = await userService.findAuthState(payload.sub);
  if (!user || user.isActive === false) {
    throw ApiError.unauthenticated("Account no longer exists or is disabled.");
  }
  if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime()) {
    throw ApiError.unauthenticated("Password was changed recently. Please log in again.");
  }
  if (!(await sessionService.isActive(payload.jti, payload.sub))) {
    throw ApiError.unauthenticated(SESSION_ENDED);
  }

  req.user = {
    id: String(user._id),
    role: user.role,
    sessionId: payload.jti,
    ...(user.tenantId && { tenantId: String(user.tenantId) }),
  };
  res.locals.authenticated = true;
  next();
});

/** Attaches `req.user` when a valid session exists; never fails. (Legacy read paths only.) */
export const optionalAuthenticate = (req: Request, res: Response, next: NextFunction): void => {
  if (!sessionCookie.read(req)) {
    next();
    return;
  }
  authenticate(req, res, (err?: unknown) => {
    if (err) {
      delete req.user;
      res.locals.authenticated = false;
    }
    next();
  });
};
