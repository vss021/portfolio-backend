import { type Request, type Response } from "express";

import { actorOf, asyncHandler, respond } from "@/shared/http";
import { getFiles } from "@/shared/http/middleware/upload";

import { projectGallery } from "./project-gallery.service";

export const projectGalleryController = {
  add: asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    const files = getFiles(req, "images");
    const data = await projectGallery.add(req.tenantContext!, req.params.id, files, actorOf(req));
    respond(res, 201, { message: `${files.length} image${files.length === 1 ? "" : "s"} added.`, data });
  }),

  remove: asyncHandler(async (req: Request<{ id: string; imageId: string }>, res: Response) => {
    const data = await projectGallery.remove(
      req.tenantContext!,
      req.params.id,
      req.params.imageId,
      actorOf(req),
    );
    respond(res, 200, { message: "Image removed.", data });
  }),
};
