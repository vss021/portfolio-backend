import { type Request, type Response, Router } from "express";

import { requireTenantAccess } from "@/modules/tenants";
import { asyncHandler, respond } from "@/shared/http";
import { validate } from "@/shared/http/middleware/validate";
import { authorize, PERMISSIONS } from "@/shared/rbac";

import { auditQuery } from "./audit.query";
import {
  type ListPlatformAuditQuery,
  listPlatformAuditSchema,
  type ListTenantAuditQuery,
  listTenantAuditSchema,
} from "./audit.schemas";

const auditController = {
  listPlatform: asyncHandler(async (req: Request, res: Response) => {
    const { items, meta } = await auditQuery.listPlatform(req.query as unknown as ListPlatformAuditQuery);
    respond(res, 200, { data: items, meta });
  }),

  listTenant: asyncHandler(async (req: Request, res: Response) => {
    const { items, meta } = await auditQuery.listTenant(
      req.tenantContext!.tenantId,
      req.query as unknown as ListTenantAuditQuery,
    );
    respond(res, 200, { data: items, meta });
  }),
};

/** Mounted at /admin/audit-events (Super Admin, already authenticated). */
export const adminAuditRouter = Router().get(
  "/",
  authorize(PERMISSIONS.AUDIT_READ_PLATFORM),
  validate({ query: listPlatformAuditSchema }),
  auditController.listPlatform,
);

/** Mounted at /client/audit-events (session). Tenant scope comes from the session only. */
export const clientAuditRouter = Router().get(
  "/",
  authorize(PERMISSIONS.AUDIT_READ_TENANT),
  requireTenantAccess("read"),
  validate({ query: listTenantAuditSchema }),
  auditController.listTenant,
);
