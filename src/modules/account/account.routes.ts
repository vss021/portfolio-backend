import { Router } from "express";

import { validate } from "@/shared/http/middleware/validate";
import { authorize, PERMISSIONS } from "@/shared/rbac";

import { accountController } from "./account.controller";
import * as schemas from "./account.schemas";

/** Mounted at /api/v1/account after `authenticate`: the caller's own profile and panel settings. */
export const accountRouter = Router()
  .use(authorize(PERMISSIONS.PROFILE_MANAGE_SELF))
  .get("/", accountController.get)
  .patch("/profile", validate({ body: schemas.updateProfileSchema }), accountController.updateProfile)
  .patch(
    "/preferences",
    validate({ body: schemas.updatePreferencesSchema }),
    accountController.updatePreferences,
  )
  .delete("/preferences", accountController.resetPreferences);
