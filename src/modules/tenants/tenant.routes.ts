import { Router } from "express";

import { validate } from "@/shared/http/middleware/validate";
import { authorize, PERMISSIONS } from "@/shared/rbac";
import { idParamSchema } from "@/shared/validation";

import { tenantAdminController, tenantController } from "./tenant.controller";
import {
  changeTenantStatusSchema,
  keyIdParamSchema,
  listTenantsSchema,
  rotateKeySchema,
  rotateOwnKeySchema,
  updateKeyOriginsSchema,
  updateTenantSettingsSchema,
} from "./tenant.schemas";
import { requireTenantAccess } from "./tenant-access.middleware";

const P = PERMISSIONS;

/** Mounted under /client (session already authenticated). */
export const clientTenantRouter = Router()
  .get("/tenant", authorize(P.TENANT_DASHBOARD_READ), requireTenantAccess("read"), tenantController.getOwn)
  .patch(
    "/tenant/settings",
    authorize(P.PORTFOLIO_WRITE),
    requireTenantAccess("write"),
    validate({ body: updateTenantSettingsSchema }),
    tenantController.updateOwnSettings,
  )
  .get("/tenant-key", authorize(P.TENANT_KEY_READ), requireTenantAccess("read"), tenantController.listOwnKeys)
  // Self-service key management. "write" access: suspended or offboarding workspaces are read-only.
  .post(
    "/tenant-key/rotate",
    authorize(P.TENANT_KEY_MANAGE_OWN),
    requireTenantAccess("write"),
    validate({ body: rotateOwnKeySchema }),
    tenantController.rotateOwnKey,
  )
  .patch(
    "/tenant-key/:keyId/origins",
    authorize(P.TENANT_KEY_MANAGE_OWN),
    requireTenantAccess("write"),
    validate({ params: keyIdParamSchema, body: updateKeyOriginsSchema }),
    tenantController.updateOwnKeyOrigins,
  )
  .post(
    "/tenant-key/:keyId/revoke",
    authorize(P.TENANT_KEY_MANAGE_OWN),
    requireTenantAccess("write"),
    validate({ params: keyIdParamSchema }),
    tenantController.revokeOwnRotatedKey,
  );

/** Mounted at /admin/tenants (Super Admin, already authenticated). */
export const adminTenantRouter = Router()
  .get("/", authorize(P.TENANTS_READ_ANY), validate({ query: listTenantsSchema }), tenantAdminController.list)
  .get("/:id", authorize(P.TENANTS_READ_ANY), validate({ params: idParamSchema }), tenantAdminController.get)
  .patch(
    "/:id/status",
    authorize(P.TENANTS_MANAGE_ANY),
    validate({ params: idParamSchema, body: changeTenantStatusSchema }),
    tenantAdminController.changeStatus,
  )
  .post(
    "/:id/keys/rotate",
    authorize(P.TENANT_KEY_ROTATE),
    validate({ params: idParamSchema, body: rotateKeySchema }),
    tenantAdminController.rotateKey,
  );
