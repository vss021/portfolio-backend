import { type Request, type Response } from "express";

import { actorOf, asyncHandler, respond } from "@/shared/http";

import { tenantKeyService } from "./keys/tenant-key.service";
import { type ChangeTenantStatusInput, type ListTenantsQuery } from "./tenant.schemas";
import { tenantService } from "./tenant.service";
import { tenantAdminService } from "./tenant-admin.service";

interface IdParams {
  id: string;
}

/** Client Admin views of their OWN tenant (scope from req.tenantContext). */
export const tenantController = {
  getOwn: asyncHandler(async (req: Request, res: Response) => {
    respond(res, 200, { data: await tenantService.getSummary(req.tenantContext!.tenantId) });
  }),

  /** Key metadata only: the token is shown once at issuance and never again. */
  listOwnKeys: asyncHandler(async (req: Request, res: Response) => {
    respond(res, 200, { data: await tenantKeyService.listMetadata(req.tenantContext!.tenantId) });
  }),
};

/** Super Admin tenant management (metadata only, never tenant content). */
export const tenantAdminController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const { status, ...query } = req.query as unknown as ListTenantsQuery;
    const { items, meta } = await tenantAdminService.list(query, status);
    respond(res, 200, { data: items, meta });
  }),

  get: asyncHandler(async (req: Request<IdParams>, res: Response) => {
    respond(res, 200, { data: await tenantAdminService.get(req.params.id) });
  }),

  changeStatus: asyncHandler(
    async (req: Request<IdParams, unknown, ChangeTenantStatusInput>, res: Response) => {
      const data = await tenantAdminService.changeStatus(req.params.id, req.body, actorOf(req));
      respond(res, 200, { message: "Tenant status updated.", data });
    },
  ),

  rotateKey: asyncHandler(async (req: Request<IdParams, unknown, { reason: string }>, res: Response) => {
    const { keyId, token } = await tenantKeyService.rotate(req.params.id, {
      actor: actorOf(req),
      reason: req.body.reason,
    });
    respond(res, 201, {
      message: "Key rotated. Previous keys stay valid for 24 hours.",
      data: { keyId, token },
    });
  }),
};
