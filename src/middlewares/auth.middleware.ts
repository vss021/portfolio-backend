import { NextFunction, Request, Response } from "express";
import { Permission } from "../constants/permissions";
import { hasPermission } from "../constants/roles";
import { User } from "../modules/user/user.model";
import { AUTH_COOKIE, tokenService } from "../services/token.service";
import { ApiError } from "../utils/ApiError";
import { catchAsync } from "../utils/catchAsync";

const extractToken = (req: Request): string | undefined => {
  const cookieToken = (req.cookies as Record<string, string | undefined>)?.[AUTH_COOKIE];
  if (cookieToken) return cookieToken;
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim();
  return undefined;
};

/** Verifies the session and attaches `req.user = { id, role, tenantId? }`. */
export const authenticate = catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
  const token = extractToken(req);
  if (!token) throw ApiError.unauthorized();

  let payload;
  try {
    payload = tokenService.verify(token);
  } catch {
    throw ApiError.unauthorized("Invalid or expired session. Please log in again.");
  }

  const user = await User.findById(payload.sub).select("role tenantId isActive passwordChangedAt").lean().exec();
  if (!user || user.isActive === false) {
    throw ApiError.unauthorized("Account no longer exists or is disabled.");
  }
  if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime()) {
    throw ApiError.unauthorized("Password was changed recently. Please log in again.");
  }

  // Role and tenant come from the DB, never the token: changes apply immediately.
  req.user = {
    id: String(user._id),
    role: user.role,
    ...(user.tenantId && { tenantId: String(user.tenantId) }),
  };
  next();
});

/** Default deny: passes only if the role has ALL listed permissions. */
export const authorize =
  (...permissions: Permission[]) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(ApiError.unauthorized());
    const allowed = permissions.every((p) => hasPermission(req.user!.role, p));
    next(allowed ? undefined : ApiError.forbidden());
  };

/** For legacy endpoints that serve both anonymous visitors and signed-in admins. */
export const optionalAuthenticate = (req: Request, res: Response, next: NextFunction): void => {
  if (!extractToken(req)) return next();
  authenticate(req, res, (err?: unknown) => {
    if (err) req.user = undefined;
    next();
  });
};
