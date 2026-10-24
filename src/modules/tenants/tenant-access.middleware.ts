import { type NextFunction, type Request, type Response } from "express";

import { env } from "@/config/env";
import { ApiError, asyncHandler } from "@/shared/http";

import { tenantKeyService } from "./keys/tenant-key.service";
import { tenantService } from "./tenant.service";

export const PORTFOLIO_KEY_HEADER = "x-portfolio-key";

/**
 * Dashboard routes: derives the tenant from the VERIFIED session (never from
 * the request) and enforces the tenant-status policy. Accounts without a
 * tenant (super_admin) are rejected: no routine access to tenant content.
 */
export const requireTenantAccess = (mode: "read" | "write") =>
  asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw ApiError.unauthenticated();
    const { tenantId } = req.user;
    if (!tenantId) throw ApiError.forbidden("This account has no tenant workspace.");

    const state = await tenantService.getAccessState(tenantId);
    if (!state?.access.dashboardRead) throw ApiError.forbidden("This workspace is not available.");
    if (mode === "write" && !state.access.dashboardWrite) {
      throw new ApiError("TENANT_READ_ONLY", `This workspace is ${state.status}; changes are disabled.`);
    }

    req.tenantContext = { tenantId, source: "session" };
    next();
  });

/**
 * Public routes: resolves the tenant from the publishable key in
 * `X-Portfolio-Key`. The key only says WHICH tenant's published data to read;
 * it grants nothing else.
 *
 * `allowLegacyDefault`: legacy aliases used by the pre-tenancy frontend fall
 * back to `LEGACY_PUBLIC_TENANT_ID` when no key is sent.
 */
export const resolvePublicTenant = ({ allowLegacyDefault = false } = {}) =>
  asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    const token = req.get(PORTFOLIO_KEY_HEADER);

    if (!token) {
      const fallback = allowLegacyDefault ? env.LEGACY_PUBLIC_TENANT_ID : undefined;
      if (!fallback) {
        throw new ApiError(
          "INVALID_PORTFOLIO_KEY",
          'Missing portfolio key. Send it in the "X-Portfolio-Key" header.',
        );
      }
      if (!(await tenantService.getAccessState(fallback))?.publiclyVisible) {
        throw ApiError.notFound("Portfolio");
      }
      res.setHeader("Deprecation", "true");
      req.tenantContext = { tenantId: fallback, source: "legacy_default" };
      next();
      return;
    }

    const key = await tenantKeyService.verify(token);
    if (!key) throw new ApiError("INVALID_PORTFOLIO_KEY", "Invalid or revoked portfolio key.");

    // Browser-origin restriction is abuse control, NOT authentication.
    const origin = req.headers.origin;
    if (origin && key.allowedOrigins.length && !key.allowedOrigins.includes(origin)) {
      throw new ApiError("ORIGIN_NOT_ALLOWED", "This origin is not allowed for this portfolio key.");
    }

    // Same 404 for suspended, provisioning and unknown tenants: no status leak.
    if (!(await tenantService.getAccessState(key.tenantId))?.publiclyVisible) {
      throw ApiError.notFound("Portfolio");
    }

    req.tenantContext = { tenantId: key.tenantId, source: "publishable_key", keyId: key.keyId };
    next();
  });
