import { Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { getFile } from "../middlewares/upload.middleware";
import { ApiError } from "../utils/ApiError";
import { respond } from "../utils/ApiResponse";
import { catchAsync } from "../utils/catchAsync";
import { Actor, Input, Visibility, createContentService } from "./contentService";
import { IContentPublishing } from "./schemaPlugins";
import { ListQuery } from "./validation";

// `repo` is internal to services; omitting it keeps the type variance-free across models.
type ContentService = Omit<ReturnType<typeof createContentService<IContentPublishing>>, "repo">;

interface ControllerConfig {
  /** Legacy response keys, e.g. `{ list: "projects", item: "project" }`. */
  keys: { list: string; item: string };
  label: string;
  fileField?: string;
  hasSlug?: boolean;
}

/** Drafts are visible only through a verified dashboard session. */
export const visibilityOf = (req: Request): Visibility => ({
  publicOnly: req.tenantContext?.source !== "session",
});

export const actorOf = (req: Pick<Request, "user" | "id">): Actor => ({ userId: req.user?.id, requestId: req.id });

/** HTTP adapter shared by all content modules. Tenant scope always comes from `req.tenantContext`. */
export const createContentController = (svc: ContentService, cfg: ControllerConfig) => {
  const file = (req: Request) => (cfg.fileField ? getFile(req, cfg.fileField) : undefined);

  return {
    list: catchAsync(async (req: Request, res: Response) => {
      const { items, meta } = await svc.list(req.tenantContext!, req.query as unknown as ListQuery, visibilityOf(req));
      respond(res, 200, { data: items, meta, legacyKey: cfg.keys.list });
    }),

    /** Accepts an ObjectId or, for resources that have one, a slug. */
    get: catchAsync(async (req: Request<{ id: string }>, res: Response) => {
      const { id } = req.params;
      // Never build a slug filter for models without one: strictQuery would
      // silently drop it and match an arbitrary document.
      if (!isValidObjectId(id) && !cfg.hasSlug) throw ApiError.notFound(cfg.label);
      const filter = isValidObjectId(id) ? { _id: id } : { slug: String(id).toLowerCase() };
      const item = await svc.findOne(req.tenantContext!, filter as never, visibilityOf(req));
      respond(res, 200, { data: item, legacyKey: cfg.keys.item });
    }),

    create: catchAsync(async (req: Request, res: Response) => {
      const item = await svc.create(req.tenantContext!, req.body as Input, actorOf(req), file(req));
      respond(res, 201, { message: `${cfg.label} added successfully!`, data: item, legacyKey: cfg.keys.item });
    }),

    update: catchAsync(async (req: Request<{ id: string }>, res: Response) => {
      const item = await svc.update(req.tenantContext!, req.params.id, req.body as Input, actorOf(req), file(req));
      respond(res, 200, { message: `${cfg.label} updated!`, data: item, legacyKey: cfg.keys.item });
    }),

    remove: catchAsync(async (req: Request<{ id: string }>, res: Response) => {
      await svc.remove(req.tenantContext!, req.params.id, actorOf(req));
      respond(res, 200, { message: `${cfg.label} deleted successfully.` });
    }),
  };
};
