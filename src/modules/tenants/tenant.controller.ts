import { type Request, type Response } from "express";

import { asyncHandler, respond } from "@/shared/http";

import { tenantKeyService } from "./keys/tenant-key.service";
import { tenantService } from "./tenant.service";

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
