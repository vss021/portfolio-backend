import { Router } from "express";

import { bookingLimiter, invitationLimiter } from "@/shared/http/middleware/rate-limit";
import { noStore } from "@/shared/http/middleware/security";
import { validate } from "@/shared/http/middleware/validate";
import { authorize, PERMISSIONS } from "@/shared/rbac";
import { idParamSchema } from "@/shared/validation";

import { leadController } from "./lead.controller";
import * as schemas from "./lead.schemas";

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
    "/:id/notes",
    authorize(P.LEADS_MANAGE),
    validate({ params: idParamSchema, body: schemas.addNoteSchema }),
    leadController.addNote,
  )
  .patch(
    "/:id/notes/:noteId",
    authorize(P.LEADS_MANAGE),
    validate({ params: schemas.noteParamsSchema, body: schemas.updateNoteSchema }),
    leadController.updateNote,
  )
  .delete(
    "/:id/notes/:noteId",
    authorize(P.LEADS_MANAGE),
    validate({ params: schemas.noteParamsSchema }),
    leadController.deleteNote,
  )
  // No provisioning route: a workspace is created only when the client accepts the invitation.
  .post(
    "/:id/invitation",
    authorize(P.ONBOARDING_MANAGE),
    validate({ params: idParamSchema }),
    leadController.resendInvitation,
  );

/** Mounted at /public/invitations: the client opens and accepts the emailed invitation (no session, no key). */
export const publicInvitationRouter = Router()
  .use(invitationLimiter, noStore)
  .get("/:token", validate({ params: schemas.invitationParamsSchema }), leadController.getInvitation)
  .post(
    "/:token/accept",
    validate({ params: schemas.invitationParamsSchema, body: schemas.acceptInvitationSchema }),
    leadController.acceptInvitation,
  );
