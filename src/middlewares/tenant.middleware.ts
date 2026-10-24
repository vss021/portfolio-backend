import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { TENANT_ACCESS_POLICY } from "../constants/lifecycle";
import { Tenant } from "../modules/tenant/tenant.model";
import { tenantKeyService } from "../modules/tenantKey/tenantKey.service";
import { ApiError } from "../utils/ApiError";
import { catchAsync } from "../utils/catchAsync";

export const PORTFOLIO_KEY_HEADER = "x-portfolio-key";

const loadTenantPolicy = async (tenantId: string) => {
  const tenant = await Tenant.findById(tenantId).select("status publicAccessEnabled").lean().exec();
  return tenant ? { tenant, policy: TENANT_ACCESS_POLICY[tenant.status] } : null;
};

/**
 * Dashboard routes: derives the tenant from the VERIFIED session (never from
 * the request) and enforces the tenant-status policy.
 *
 * Users without a tenant (super_admin) are rejected: platform operators have
 * no routine access to tenant content (decision D5).
 */
export const requireTenantAccess = (mode: "read" | "write") =>
  catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
    const tenantId = req.user?.tenantId;
    if (!req.user) throw ApiError.unauthorized();
    if (!tenantId) throw ApiError.forbidden("This account has no tenant workspace.");

    const loaded = await loadTenantPolicy(tenantId);
    if (!loaded || !loaded.policy.dashboardRead) throw ApiError.forbidden("This workspace is not available.");
    if (mode === "write" && !loaded.policy.dashboardWrite) {
      throw ApiError.forbidden(`This workspace is ${loaded.tenant.status}; changes are disabled.`);
    }

    req.tenantContext = { tenantId, source: "session" };
    next();
  });

const isPubliclyVisible = (loaded: Awaited<ReturnType<typeof loadTenantPolicy>>) =>
  !!loaded && loaded.policy.publicRead && loaded.tenant.publicAccessEnabled !== false;

/**
 * Public routes: resolves the tenant from a publishable key in the
 * `X-Portfolio-Key` header. The key only identifies which tenant's PUBLISHED
 * data to read; it grants nothing else (PRD §6.3).
 *
 * `allowLegacyDefault`: legacy aliases used by the not-yet-migrated frontend
 * fall back to `LEGACY_PUBLIC_TENANT_ID` (plan B1.7) and get a `Deprecation` header.
 */
export const resolvePublicTenant = ({ allowLegacyDefault = false } = {}) =>
  catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const token = req.get(PORTFOLIO_KEY_HEADER);

    if (!token) {
      if (allowLegacyDefault && env.LEGACY_PUBLIC_TENANT_ID) {
        if (!isPubliclyVisible(await loadTenantPolicy(env.LEGACY_PUBLIC_TENANT_ID))) {
          throw ApiError.notFound("Portfolio");
        }
        res.setHeader("Deprecation", "true");
        req.tenantContext = { tenantId: env.LEGACY_PUBLIC_TENANT_ID, source: "legacy_default" };
        return next();
      }
      throw ApiError.unauthorized(`Missing portfolio key. Send it in the "X-Portfolio-Key" header.`);
    }

    const key = await tenantKeyService.verify(token);
    if (!key) throw ApiError.unauthorized("Invalid or revoked portfolio key.");

    // Browser-origin restriction: abuse control only, NOT authentication (PRD §6.3).
    const origin = req.headers.origin;
    if (origin && key.allowedOrigins.length && !key.allowedOrigins.includes(origin)) {
      throw ApiError.forbidden("This origin is not allowed for this portfolio key.");
    }

    // Same 404 for suspended, provisioning and unknown tenants: no status leak.
    if (!isPubliclyVisible(await loadTenantPolicy(key.tenantId))) throw ApiError.notFound("Portfolio");

    req.tenantContext = { tenantId: key.tenantId, source: "publishable_key", keyId: key.keyId };
    next();
  });
