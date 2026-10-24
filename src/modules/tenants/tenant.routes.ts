import { Router } from "express";

import { authorize, PERMISSIONS } from "@/shared/rbac";

import { tenantController } from "./tenant.controller";
import { requireTenantAccess } from "./tenant-access.middleware";

/** Mounted under /client (session already authenticated). */
export const clientTenantRouter = Router()
  .get(
    "/tenant",
    authorize(PERMISSIONS.TENANT_DASHBOARD_READ),
    requireTenantAccess("read"),
    tenantController.getOwn,
  )
  .get(
    "/tenant-key",
    authorize(PERMISSIONS.TENANT_KEY_READ),
    requireTenantAccess("read"),
    tenantController.listOwnKeys,
  );
