import { Router } from "express";
import rateLimit from "express-rate-limit";

import { env } from "@/config/env";
import { validate } from "@/shared/http/middleware/validate";
import { authorize, PERMISSIONS } from "@/shared/rbac";
import { idParamSchema } from "@/shared/validation";

import { leadController } from "./lead.controller";
import * as schemas from "./lead.schemas";

const bookingLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => env.isTest,
  message: { success: false, code: "RATE_LIMITED", message: "Too many requests. Please try again later." },
});

/** Mounted at /public/demo-requests (no tenant: leads exist before tenants). */
export const publicBookingRouter = Router().post(
  "/",
  bookingLimiter,
  validate({ body: schemas.bookingSchema }),
  leadController.submitBooking,
);

const P = PERMISSIONS;

/** Mounted at /admin/leads (Super Admin, already authenticated). */
export const adminLeadRouter = Router()
  .get("/", authorize(P.LEADS_READ), validate({ query: schemas.listLeadsSchema }), leadController.list)
  .get("/board", authorize(P.LEADS_READ), leadController.board)
  .get("/:id", authorize(P.LEADS_READ), validate({ params: idParamSchema }), leadController.get)
  .patch(
    "/:id",
    authorize(P.LEADS_MANAGE),
    validate({ params: idParamSchema, body: schemas.updateLeadSchema }),
    leadController.update,
  )
  .patch(
    "/:id/stage",
    authorize(P.LEADS_MANAGE),
    validate({ params: idParamSchema, body: schemas.changeStageSchema }),
    leadController.changeStage,
  )
  .post(
    "/:id/activities",
    authorize(P.LEADS_MANAGE),
    validate({ params: idParamSchema, body: schemas.addActivitySchema }),
    leadController.addActivity,
  )
  .post(
    "/:id/provision",
    authorize(P.ONBOARDING_MANAGE),
    validate({ params: idParamSchema, body: schemas.provisionSchema }),
    leadController.provision,
  );
