import { Router } from "express";

import { validate } from "@/shared/http/middleware/validate";
import { authorize, PERMISSIONS } from "@/shared/rbac";
import { idParamSchema } from "@/shared/validation";

import { tenantAdminController, tenantController } from "./tenant.controller";
import { changeTenantStatusSchema, listTenantsSchema, rotateKeySchema } from "./tenant.schemas";
import { requireTenantAccess } from "./tenant-access.middleware";

const P = PERMISSIONS;

/** Mounted under /client (session already authenticated). */
export const clientTenantRouter = Router()
  .get("/tenant", authorize(P.TENANT_DASHBOARD_READ), requireTenantAccess("read"), tenantController.getOwn)
  .get(
    "/tenant-key",
    authorize(P.TENANT_KEY_READ),
    requireTenantAccess("read"),
    tenantController.listOwnKeys,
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
