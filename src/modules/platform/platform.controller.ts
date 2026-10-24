import { type Request, type Response } from "express";

import { leadService } from "@/modules/leads";
import { tenantAdminService } from "@/modules/tenants";
import { asyncHandler, respond } from "@/shared/http";

/** Super Admin overview: aggregates only (no tenant content). */
export const platformController = {
  dashboard: asyncHandler(async (_req: Request, res: Response) => {
    const [leads, tenants] = await Promise.all([leadService.summary(), tenantAdminService.countByStatus()]);
    respond(res, 200, { data: { leads, tenants } });
  }),
};
