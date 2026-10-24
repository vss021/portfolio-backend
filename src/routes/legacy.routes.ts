import { NextFunction, Request, Response, Router } from "express";
import { PERMISSIONS, Permission } from "../constants/permissions";
import { crudRoutes } from "../core/crudRoutes";
import { idParamSchema } from "../core/validation";
import { authenticate, authorize, optionalAuthenticate } from "../middlewares/auth.middleware";
import { authLimiter, messageLimiter } from "../middlewares/rateLimit.middleware";
import { publicCache } from "../middlewares/security.middleware";
import { requireTenantAccess, resolvePublicTenant } from "../middlewares/tenant.middleware";
import { validateFiles } from "../middlewares/upload.middleware";
import { validate } from "../middlewares/validate.middleware";
import { authController } from "../modules/auth/auth.controller";
import * as authV from "../modules/auth/auth.validation";
import { messageController } from "../modules/message/message.controller";
import { messageListQuerySchema, sendMessageSchema } from "../modules/message/message.validation";
import { portfolioProfileController } from "../modules/portfolioProfile/portfolioProfile.controller";
import { legacyUpdateProfileSchema } from "../modules/portfolioProfile/portfolioProfile.validation";
import { CONTENT_RESOURCES, legacyPublishedByDefault } from "./content";

/**
 * DEPRECATED pre-tenancy paths used by the current frontend (plan §1.3-G).
 * They run through exactly the same tenant middleware as the new families
 * and are covered by the cross-tenant test suite. Removed in Phase F4.
 */
const router = Router();
const P = PERMISSIONS;

/**
 * Read paths shared by the public portfolio and the dashboard:
 *  - signed-in Client Admin → their own tenant, drafts included
 *  - anyone else → publishable key, or the legacy default tenant
 */
const legacyReadTenant = [
  optionalAuthenticate,
  (req: Request, res: Response, next: NextFunction) =>
    req.user?.tenantId
      ? requireTenantAccess("read")(req, res, next)
      : resolvePublicTenant({ allowLegacyDefault: true })(req, res, next),
];

const write = (permission: Permission = P.PORTFOLIO_WRITE) => [authenticate, authorize(permission), requireTenantAccess("write")];

// ── Content resources ──────────────────────────────────────────────────────
for (const r of CONTENT_RESOURCES) {
  const c = r.controller;
  const resourceRouter = crudRoutes({
    list: [...legacyReadTenant, publicCache(), validate({ query: r.listQuery }), c.list],
    get: [...legacyReadTenant, publicCache(), validate({ params: idParamSchema }), c.get],
    create: [...write(), validateFiles(r.files?.create ?? {}), legacyPublishedByDefault, validate({ body: r.create }), c.create],
    update: [...write(), validateFiles(r.files?.update ?? {}), validate({ params: idParamSchema, body: r.update }), c.update],
    remove: [...write(), validate({ params: idParamSchema }), c.remove],
  });
  router.use(r.legacyPaths, resourceRouter);
}

// ── Messages ───────────────────────────────────────────────────────────────
const messages = Router();
messages.post(
  "/send",
  resolvePublicTenant({ allowLegacyDefault: true }),
  messageLimiter,
  validate({ body: sendMessageSchema }),
  messageController.send
);
messages.get(
  ["/", "/getall"],
  authenticate,
  authorize(P.MESSAGES_READ),
  requireTenantAccess("read"),
  validate({ query: messageListQuerySchema }),
  messageController.list
);
messages.delete(
  ["/delete/:id", "/:id"],
  ...write(P.MESSAGES_DELETE),
  validate({ params: idParamSchema }),
  messageController.remove
);
router.use(["/message", "/messages"], messages);

// ── User / auth ────────────────────────────────────────────────────────────
const user = Router();
user.post("/login", authLimiter, validate({ body: authV.loginSchema }), authController.login);
user.post("/logout", authController.logout);
user.get("/logout", authController.logout);
user.get("/me", authenticate, authController.me);
user.get("/portfolio", resolvePublicTenant({ allowLegacyDefault: true }), publicCache(120), portfolioProfileController.getPublic);
user.post("/password/forgot", authLimiter, validate({ body: authV.forgotPasswordSchema }), authController.forgotPassword);
user.put(
  "/password/reset/:token",
  authLimiter,
  validate({ params: authV.resetPasswordParamsSchema, body: authV.resetPasswordSchema }),
  authController.resetPassword
);

const updateProfile = [
  ...write(P.PORTFOLIO_WRITE),
  validateFiles({ avatar: { kind: "image", maxSizeMB: 3 }, resume: { kind: "document", maxSizeMB: 5 } }),
  validate({ body: legacyUpdateProfileSchema }),
  authController.legacyUpdateProfile,
];
user.put(["/me/profile/update", "/update/profile"], ...updateProfile);

const updatePassword = [authenticate, validate({ body: authV.updatePasswordSchema }), authController.updatePassword];
user.put(["/password/update", "/update/password"], ...updatePassword);
router.use("/user", user);

export default router;
