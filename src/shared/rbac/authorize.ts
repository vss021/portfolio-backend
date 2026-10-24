import { type NextFunction, type Request, type Response } from "express";

import { ApiError } from "@/shared/http/api-error";

import { type Permission } from "./permissions";
import { hasPermission } from "./roles";

/**
 * Default-deny permission gate. Runs after `authenticate`; passes only if the
 * caller's role grants ALL listed permissions. Tenant ownership is a separate
 * check (`requireTenantAccess`).
 */
export const authorize =
  (...permissions: Permission[]) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const { user } = req;
    if (!user) {
      next(ApiError.unauthenticated());
      return;
    }
    next(permissions.every((p) => hasPermission(user.role, p)) ? undefined : ApiError.forbidden());
  };
