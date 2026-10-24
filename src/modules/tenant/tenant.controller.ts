import { Request, Response } from "express";
import { respond } from "../../utils/ApiResponse";
import { ApiError } from "../../utils/ApiError";
import { catchAsync } from "../../utils/catchAsync";
import { tenantKeyService } from "../tenantKey/tenantKey.service";
import { Tenant } from "./tenant.model";

/** Client Admin views of their OWN tenant (scope from req.tenantContext). */
export const clientTenantController = {
  get: catchAsync(async (req: Request, res: Response) => {
    const tenant = await Tenant.findById(req.tenantContext!.tenantId)
      .select("name slug status publicAccessEnabled onboardingStatus activatedAt settings createdAt")
      .lean()
      .exec();
    if (!tenant) throw ApiError.notFound("Tenant");
    respond(res, 200, { data: tenant });
  }),

  /** Key metadata only: the full token is shown once at issuance and never again. */
  keys: catchAsync(async (req: Request, res: Response) => {
    respond(res, 200, { data: await tenantKeyService.listMetadata(req.tenantContext!.tenantId) });
  }),
};
