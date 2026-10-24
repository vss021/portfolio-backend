import { Router } from "express";

import { authenticate, authRouter } from "@/modules/auth";
import { publicBookingRouter } from "@/modules/leads";
import { adminRouter } from "@/modules/platform";
import { clientPortfolioRouter, publicContactRouter, publicPortfolioRouter } from "@/modules/portfolio";
import { clientTenantRouter, resolvePublicTenant } from "@/modules/tenants";
import { publicKeyLimiter } from "@/shared/http/middleware/rate-limit";
import { noStore, originGuard, publicCors, strictCors } from "@/shared/http/middleware/security";

import { healthRouter } from "./health.routes";
import { legacyRouter } from "./legacy/legacy.router";

/**
 * /api/v1: composes the route FAMILIES. Each family owns its CORS policy,
 * CSRF protection and the source of tenant context:
 *
 *   /health   any origin                      no tenant
 *   /public   any origin, NO credentials      tenant ← publishable key (X-Portfolio-Key)
 *   /auth     allowlist + cookies + CSRF      no tenant
 *   /client   allowlist + cookies + CSRF      tenant ← authenticated session
 *   /admin    allowlist + cookies + CSRF      platform scope (Super Admin permissions)
 *   (legacy)  allowlist + cookies + CSRF      session, else key, else LEGACY_PUBLIC_TENANT_ID
 *
 * Modules export routers; this file only decides where and behind what they mount.
 */
export const v1Router = (): Router => {
  const publicFamily = Router()
    .use(resolvePublicTenant(), publicKeyLimiter)
    .use("/portfolio", publicPortfolioRouter())
    .use("/contact-messages", publicContactRouter());

  const clientFamily = Router().use(authenticate).use(clientTenantRouter).use(clientPortfolioRouter());

  return (
    Router()
      .use("/health", publicCors, healthRouter)
      // Platform-level booking form: leads exist before any tenant, so no key.
      .use("/public/demo-requests", publicCors, publicBookingRouter)
      .use("/public", publicCors, publicFamily)
      .use("/auth", strictCors, originGuard, noStore, authRouter)
      .use("/client", strictCors, originGuard, noStore, clientFamily)
      .use("/admin", strictCors, originGuard, noStore, authenticate, adminRouter())
      .use(strictCors, originGuard, legacyRouter())
  );
};
