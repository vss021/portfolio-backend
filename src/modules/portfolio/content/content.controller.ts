import { type Request, type Response } from "express";

import { actorOf, ApiError, asyncHandler, respond } from "@/shared/http";
import { getFile } from "@/shared/http/middleware/upload";
import { isObjectId, type ListQuery } from "@/shared/validation";

import { type ContentInput, type ContentService, type Visibility } from "./content.service";

/** The service surface a controller needs (excludes the internal repository). */
type ControllerService = Omit<ContentService, "repo">;

export interface ContentControllerConfig {
  label: string;
  /** Multipart field holding the resource's file, if any. */
  fileField?: string;
  /** Allow `GET /:id` to be a slug as well as an ObjectId. */
  hasSlug?: boolean;
}

/** Drafts are visible only through a verified dashboard session. */
export const visibilityOf = (req: Request): Visibility => ({
  publicOnly: req.tenantContext?.source !== "session",
});

/** HTTP adapter shared by all content resources. Tenant scope always comes from `req.tenantContext`. */
export const createContentController = (service: ControllerService, cfg: ContentControllerConfig) => {
  const fileOf = (req: Request) => (cfg.fileField ? getFile(req, cfg.fileField) : undefined);

  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const { items, meta } = await service.list(
        req.tenantContext!,
        req.query as unknown as ListQuery,
        visibilityOf(req),
      );
      respond(res, 200, { data: items, meta });
    }),

    get: asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
      const { id } = req.params;
      const byId = isObjectId(id);
      // Never build a slug filter for models without one: strictQuery would
      // silently drop it and match an arbitrary document.
      if (!byId && !cfg.hasSlug) throw ApiError.notFound(cfg.label);
      const filter = byId ? { _id: id } : { slug: id.toLowerCase() };
      respond(res, 200, { data: await service.findOne(req.tenantContext!, filter, visibilityOf(req)) });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const item = await service.create(
        req.tenantContext!,
        req.body as ContentInput,
        actorOf(req),
        fileOf(req),
      );
      respond(res, 201, { message: `${cfg.label} added successfully!`, data: item });
    }),

    update: asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
      const item = await service.update(
        req.tenantContext!,
        req.params.id,
        req.body as ContentInput,
        actorOf(req),
        fileOf(req),
      );
      respond(res, 200, { message: `${cfg.label} updated!`, data: item });
    }),

    reorder: asyncHandler(async (req: Request<object, unknown, { ids: string[] }>, res: Response) => {
      const data = await service.reorder(req.tenantContext!, req.body.ids, actorOf(req));
      respond(res, 200, { message: "Order saved.", data });
    }),

    remove: asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
      await service.remove(req.tenantContext!, req.params.id, actorOf(req));
      respond(res, 200, { message: `${cfg.label} deleted successfully.` });
    }),
  };
};

export type ContentController = ReturnType<typeof createContentController>;
