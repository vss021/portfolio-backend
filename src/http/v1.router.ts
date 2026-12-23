import { Router } from "express";

import { accountRouter } from "@/modules/account";
import { clientAuditRouter } from "@/modules/audit";
import { authenticate, authRouter } from "@/modules/auth";
import { publicBookingRouter, publicInvitationRouter } from "@/modules/leads";
import { adminRouter } from "@/modules/platform";
import { clientPortfolioRouter, publicContactRouter, publicPortfolioRouter } from "@/modules/portfolio";
import { clientTenantRouter, resolvePublicTenant } from "@/modules/tenants";
import { publicKeyLimiter } from "@/shared/http/middleware/rate-limit";
import { noStore, originGuard } from "@/shared/http/middleware/security";

import { healthRouter } from "./health.routes";
import { legacyRouter } from "./legacy/legacy.router";

/**
 * /api/v1: composes the route FAMILIES. Each family has its own CORS policy
 * (applied app-wide by `corsPolicy`), CSRF protection and tenant source:
 *
 *   /health   any origin                      no tenant
 *   /public   any origin, NO credentials      tenant ← publishable key (X-Portfolio-Key)
 *   /auth     allowlist + cookies + CSRF      no tenant
 *   /account  allowlist + cookies + CSRF      the caller's own user (profile, panel preferences)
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

  const clientFamily = Router()
    .use(authenticate)
    .use(clientTenantRouter)
    .use("/audit-events", clientAuditRouter)
    .use(clientPortfolioRouter());

  return (
    Router()
      .use("/health", healthRouter)
      // Platform-level booking form: leads exist before any tenant, so no key.
      .use("/public/demo-requests", publicBookingRouter)
      .use("/public/invitations", publicInvitationRouter)
      .use("/public", publicFamily)
      .use("/auth", originGuard, noStore, authRouter)
      .use("/account", originGuard, noStore, authenticate, accountRouter)
      .use("/client", originGuard, noStore, clientFamily)
      .use("/admin", originGuard, noStore, authenticate, adminRouter())
      .use(originGuard, legacyRouter())
  );
};
