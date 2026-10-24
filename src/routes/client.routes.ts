import { Router } from "express";
import { PERMISSIONS, Permission } from "../constants/permissions";
import { idParamSchema } from "../core/validation";
import { authenticate, authorize } from "../middlewares/auth.middleware";
import { requireTenantAccess } from "../middlewares/tenant.middleware";
import { validateFiles } from "../middlewares/upload.middleware";
import { validate } from "../middlewares/validate.middleware";
import { messageController } from "../modules/message/message.controller";
import { markReadSchema, messageListQuerySchema } from "../modules/message/message.validation";
import { portfolioProfileController } from "../modules/portfolioProfile/portfolioProfile.controller";
import { updateProfileSchema } from "../modules/portfolioProfile/portfolioProfile.validation";
import { clientTenantController } from "../modules/tenant/tenant.controller";
import { CONTENT_RESOURCES } from "./content";

/**
 * /api/v1/client: the Client Admin workspace. Tenant scope is derived from
 * the authenticated membership (requireTenantAccess); no route accepts a
 * client-supplied tenant id (PRD §11.4).
 */
const router = Router();
const P = PERMISSIONS;

router.use(authenticate);

const read = (permission: Permission = P.PORTFOLIO_READ) => [authorize(permission), requireTenantAccess("read")];
const write = (permission: Permission = P.PORTFOLIO_WRITE) => [authorize(permission), requireTenantAccess("write")];

router.get("/tenant", ...read(P.TENANT_DASHBOARD_READ), clientTenantController.get);
router.get("/tenant-key", ...read(P.TENANT_KEY_READ), clientTenantController.keys);

router.get("/portfolio/profile", ...read(), portfolioProfileController.get);
router.patch(
  "/portfolio/profile",
  ...write(),
  validateFiles({ avatar: { kind: "image", maxSizeMB: 3 }, resume: { kind: "document", maxSizeMB: 5 } }),
  validate({ body: updateProfileSchema }),
  portfolioProfileController.update
);

for (const r of CONTENT_RESOURCES) {
  const c = r.controller;
  router.get(r.path, ...read(), validate({ query: r.listQuery }), c.list);
  router.get(`${r.path}/:id`, ...read(), validate({ params: idParamSchema }), c.get);
  router.post(r.path, ...write(), validateFiles(r.files?.create ?? {}), validate({ body: r.create }), c.create);
  router.patch(
    `${r.path}/:id`,
    ...write(),
    validateFiles(r.files?.update ?? {}),
    validate({ params: idParamSchema, body: r.update }),
    c.update
  );
  router.delete(`${r.path}/:id`, ...write(), validate({ params: idParamSchema }), c.remove);
}

router.get("/messages", ...read(P.MESSAGES_READ), validate({ query: messageListQuerySchema }), messageController.list);
router.patch(
  "/messages/:id/read",
  ...read(P.MESSAGES_READ),
  validate({ params: idParamSchema, body: markReadSchema }),
  messageController.markRead
);
router.delete("/messages/:id", ...write(P.MESSAGES_DELETE), validate({ params: idParamSchema }), messageController.remove);

export default router;
