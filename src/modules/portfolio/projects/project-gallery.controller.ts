import { type Request, type Response } from "express";

import { actorOf, asyncHandler, respond } from "@/shared/http";
import { getFiles } from "@/shared/http/middleware/upload";

import { projectBanners, projectGallery } from "./project-gallery.service";

interface ImageParams {
  id: string;
  imageId: string;
}
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export const projectGalleryController = {
  add: asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    const files = getFiles(req, "images");
    const data = await projectGallery.add(req.tenantContext!, req.params.id, files, actorOf(req));
    respond(res, 201, { message: `${plural(files.length, "image")} added.`, data });
  }),

  remove: asyncHandler(async (req: Request<ImageParams>, res: Response) => {
    const data = await projectGallery.remove(
      req.tenantContext!,
      req.params.id,
      req.params.imageId,
      actorOf(req),
    );
    respond(res, 200, { message: "Image removed.", data });
  }),
};

export const projectBannersController = {
  add: asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    const files = getFiles(req, "banners");
    const data = await projectBanners.add(req.tenantContext!, req.params.id, files, actorOf(req));
    respond(res, 201, { message: `${plural(files.length, "banner image")} added.`, data });
  }),

  remove: asyncHandler(async (req: Request<ImageParams>, res: Response) => {
    const data = await projectBanners.remove(
      req.tenantContext!,
      req.params.id,
      req.params.imageId,
      actorOf(req),
    );
    respond(res, 200, { message: "Banner image removed.", data });
  }),

  setCover: asyncHandler(async (req: Request<ImageParams>, res: Response) => {
    const data = await projectBanners.setCover(
      req.tenantContext!,
      req.params.id,
      req.params.imageId,
      actorOf(req),
    );
    respond(res, 200, { message: "Cover image changed.", data });
  }),
};
