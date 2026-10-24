import { type Request, type Response } from "express";

import { actorOf, asyncHandler, respond } from "@/shared/http";

import { type UpdatePreferencesInput, type UpdateProfileInput } from "./account.schemas";
import { accountService } from "./account.service";

export const accountController = {
  get: asyncHandler(async (req: Request, res: Response) => {
    respond(res, 200, { data: await accountService.get(req.user!.id) });
  }),

  updateProfile: asyncHandler(async (req: Request<object, unknown, UpdateProfileInput>, res: Response) => {
    const data = await accountService.updateProfile(req.user!.id, req.body, actorOf(req));
    respond(res, 200, { message: "Profile updated.", data });
  }),

  updatePreferences: asyncHandler(
    async (req: Request<object, unknown, UpdatePreferencesInput>, res: Response) => {
      const data = await accountService.updatePreferences(req.user!.id, req.body, actorOf(req));
      respond(res, 200, { message: "Preferences saved.", data });
    },
  ),

  resetPreferences: asyncHandler(async (req: Request, res: Response) => {
    const data = await accountService.resetPreferences(req.user!.id, actorOf(req));
    respond(res, 200, { message: "Preferences reset to defaults.", data });
  }),
};
