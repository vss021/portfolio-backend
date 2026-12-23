import { Router } from "express";

import { adminAuditRouter } from "@/modules/audit";
import { adminLeadRouter } from "@/modules/leads";
import { adminTenantRouter } from "@/modules/tenants";
import { authorize, PERMISSIONS } from "@/shared/rbac";

import { platformController } from "./platform.controller";

/** Super Admin console, mounted at /admin after `authenticate`. Every route checks a platform permission. */
export const adminRouter = (): Router =>
  Router()
    .get("/dashboard", authorize(PERMISSIONS.PLATFORM_DASHBOARD_READ), platformController.dashboard)
    .use("/leads", adminLeadRouter)
    .use("/tenants", adminTenantRouter)
    .use("/audit-events", adminAuditRouter);
