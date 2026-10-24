import { type RequestHandler, Router } from "express";
import { z } from "zod";

import { type FileRules, validateFiles } from "@/shared/http/middleware/upload";
import { validate } from "@/shared/http/middleware/validate";
import { idParamSchema } from "@/shared/validation";

import { type ContentController } from "./content.controller";

/**
 * Everything needed to expose one content type over HTTP. Each resource
 * (projects, skills, …) declares one of these; routers are generated from it,
 * so every resource gets identical, tested behaviour.
 */
export interface ContentResource {
  /** Path segment, e.g. "/projects". */
  path: string;
  controller: ContentController;
  schemas: { list: z.ZodType; create: z.ZodType; update: z.ZodType };
  files?: { create: FileRules; update: FileRules };
}

/** Helper for the common "one file field" case. */
export const singleFile = (field: string, kind: FileRules[string]["kind"], maxSizeMB: number) => ({
  create: { [field]: { kind, required: true, maxSizeMB } },
  update: { [field]: { kind, maxSizeMB } },
});

/** Public detail routes accept an ObjectId or (for slugged resources) a slug. */
const idOrSlugParam = validate({ params: z.object({ id: z.string().trim().min(1).max(100) }) });

/** Public read routes: GET /, GET /:idOrSlug. Tenant comes from the publishable key. */
export const publicContentRouter = (r: ContentResource): Router =>
  Router()
    .get("/", validate({ query: r.schemas.list }), r.controller.list)
    .get("/:id", idOrSlugParam, r.controller.get);

/**
 * Client workspace routes: full CRUD. `read`/`write` are the permission +
 * tenant-access guards supplied by the composing router.
 */
export const clientContentRouter = (
  r: ContentResource,
  guards: { read: RequestHandler[]; write: RequestHandler[] },
): Router =>
  Router()
    .get("/", ...guards.read, validate({ query: r.schemas.list }), r.controller.list)
    .get("/:id", ...guards.read, validate({ params: idParamSchema }), r.controller.get)
    .post(
      "/",
      ...guards.write,
      validateFiles(r.files?.create ?? {}),
      validate({ body: r.schemas.create }),
      r.controller.create,
    )
    .patch(
      "/:id",
      ...guards.write,
      validateFiles(r.files?.update ?? {}),
      validate({ params: idParamSchema, body: r.schemas.update }),
      r.controller.update,
    )
    .delete("/:id", ...guards.write, validate({ params: idParamSchema }), r.controller.remove);
