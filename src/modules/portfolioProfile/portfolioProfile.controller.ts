import { Request, Response } from "express";
import { actorOf } from "../../core/contentController";
import { getFile } from "../../middlewares/upload.middleware";
import { respond } from "../../utils/ApiResponse";
import { catchAsync } from "../../utils/catchAsync";
import { portfolioProfileService } from "./portfolioProfile.service";
import { UpdateProfileInput } from "./portfolioProfile.validation";

export const profileFiles = (req: Pick<Request, "files">) => ({
  avatar: getFile(req, "avatar"),
  resume: getFile(req, "resume"),
});

export const portfolioProfileController = {
  getPublic: catchAsync(async (req: Request, res: Response) => {
    const data = await portfolioProfileService.getPublic(req.tenantContext!);
    respond(res, 200, { data, legacyKey: "user" });
  }),

  get: catchAsync(async (req: Request, res: Response) => {
    const data = await portfolioProfileService.get(req.tenantContext!);
    respond(res, 200, { data });
  }),

  update: catchAsync(async (req: Request<object, unknown, UpdateProfileInput>, res: Response) => {
    const data = await portfolioProfileService.update(req.tenantContext!, req.body, profileFiles(req), actorOf(req));
    respond(res, 200, { message: "Profile updated!", data });
  }),
};
