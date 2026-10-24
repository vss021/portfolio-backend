import { type Request, type Response } from "express";

import { actorOf, asyncHandler, respond } from "@/shared/http";
import { getFile } from "@/shared/http/middleware/upload";

import { type UpdateProfileInput } from "./profile.schemas";
import { type ProfileFiles, profileService } from "./profile.service";

export const profileFilesOf = (req: Pick<Request, "files">): ProfileFiles => ({
  avatar: getFile(req, "avatar"),
  resume: getFile(req, "resume"),
});

export const profileController = {
  getPublic: asyncHandler(async (req: Request, res: Response) => {
    respond(res, 200, { data: await profileService.getPublic(req.tenantContext!) });
  }),

  get: asyncHandler(async (req: Request, res: Response) => {
    respond(res, 200, { data: await profileService.get(req.tenantContext!) });
  }),

  update: asyncHandler(async (req: Request<object, unknown, UpdateProfileInput>, res: Response) => {
    const data = await profileService.update(req.tenantContext!, req.body, profileFilesOf(req), actorOf(req));
    respond(res, 200, { message: "Profile updated!", data });
  }),
};
