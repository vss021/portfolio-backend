import { type RequestHandler, Router } from "express";
import { z } from "zod";

import { requireTenantAccess } from "@/modules/tenants";
import { contactLimiter } from "@/shared/http/middleware/rate-limit";
import { publicCache } from "@/shared/http/middleware/security";
import { validateFileList, validateFiles } from "@/shared/http/middleware/upload";
import { validate } from "@/shared/http/middleware/validate";
import { authorize, type Permission, PERMISSIONS } from "@/shared/rbac";
import { idParamSchema, objectId } from "@/shared/validation";

import { codingPlatformResource } from "./coding-platforms/coding-platform.resource";
import { clientContentRouter, type ContentResource, publicContentRouter } from "./content/content.resource";
import { messageController } from "./messages/message.controller";
import { listMessagesSchema, markReadSchema, sendMessageSchema } from "./messages/message.schemas";
import { profileController } from "./profile/profile.controller";
import { PROFILE_FILE_RULES, updateProfileSchema } from "./profile/profile.schemas";
import { MAX_BANNER_IMAGES, MAX_GALLERY_IMAGES } from "./projects/project.model";
import { projectResource } from "./projects/project.resource";
import { projectBannersController, projectGalleryController } from "./projects/project-gallery.controller";
import { skillResource } from "./skills/skill.resource";
import { softwareApplicationResource } from "./software-applications/software-application.resource";
import { timelineResource } from "./timelines/timeline.resource";

/** Every content type exposed by the portfolio. Add a resource here to get public + client routes. */
export const CONTENT_RESOURCES: readonly ContentResource[] = [
  projectResource,
  skillResource,
  timelineResource,
  softwareApplicationResource,
  codingPlatformResource,
];

const P = PERMISSIONS;

/** Permission + tenant-status guard pairs for the client workspace. */
export const tenantGuards = {
  read: (permission: Permission = P.PORTFOLIO_READ): RequestHandler[] => [
    authorize(permission),
    requireTenantAccess("read"),
  ],
  write: (permission: Permission = P.PORTFOLIO_WRITE): RequestHandler[] => [
    authorize(permission),
    requireTenantAccess("write"),
  ],
};

/**
 * Mounted at /public/portfolio, after `resolvePublicTenant`. Published data only.
 */
export const publicPortfolioRouter = (): Router => {
  const router = Router().use(publicCache()).get("/profile", profileController.getPublic);
  for (const resource of CONTENT_RESOURCES) router.use(resource.path, publicContentRouter(resource));
  return router;
};

/** Mounted at /public/contact-messages, after `resolvePublicTenant`. */
export const publicContactRouter = (): Router =>
  Router().post("/", contactLimiter, validate({ body: sendMessageSchema }), messageController.send);

/**
 * Mounted at /client, after `authenticate`. Tenant scope comes from the
 * session via `requireTenantAccess`; no route accepts a tenant id.
 */
export const clientPortfolioRouter = (): Router => {
  const router = Router()
    .get("/portfolio/profile", ...tenantGuards.read(), profileController.get)
    .patch(
      "/portfolio/profile",
      ...tenantGuards.write(),
      validateFiles(PROFILE_FILE_RULES),
      validate({ body: updateProfileSchema }),
      profileController.update,
    )
    .get(
      "/messages",
      ...tenantGuards.read(P.MESSAGES_READ),
      validate({ query: listMessagesSchema }),
      messageController.list,
    )
    // A state change: suspended/offboarding workspaces are read-only.
    .patch(
      "/messages/:id/read",
      ...tenantGuards.write(P.MESSAGES_READ),
      validate({ params: idParamSchema, body: markReadSchema }),
      messageController.markRead,
    )
    .delete(
      "/messages/:id",
      ...tenantGuards.write(P.MESSAGES_DELETE),
      validate({ params: idParamSchema }),
      messageController.remove,
    );

  // Project gallery: add one or many images (multipart field "images"), remove one.
  router
    .post(
      "/projects/:id/images",
      ...tenantGuards.write(),
      validate({ params: idParamSchema }),
      validateFileList("images", { kind: "image", maxSizeMB: 5, max: MAX_GALLERY_IMAGES }),
      projectGalleryController.add,
    )
    .delete(
      "/projects/:id/images/:imageId",
      ...tenantGuards.write(),
      validate({ params: z.object({ id: objectId, imageId: objectId }) }),
      projectGalleryController.remove,
    );

  // Extra banner images after the cover: add one or many (multipart field "banners"),
  // remove one, or make one the cover (swaps it with the current `projectBanner`).
  const bannerParams = validate({ params: z.object({ id: objectId, imageId: objectId }) });
  router
    .post(
      "/projects/:id/banners",
      ...tenantGuards.write(),
      validate({ params: idParamSchema }),
      validateFileList("banners", { kind: "image", maxSizeMB: 5, max: MAX_BANNER_IMAGES }),
      projectBannersController.add,
    )
    .delete(
      "/projects/:id/banners/:imageId",
      ...tenantGuards.write(),
      bannerParams,
      projectBannersController.remove,
    )
    .post(
      "/projects/:id/banners/:imageId/cover",
      ...tenantGuards.write(),
      bannerParams,
      projectBannersController.setCover,
    );

  const guards = { read: tenantGuards.read(), write: tenantGuards.write() };
  for (const resource of CONTENT_RESOURCES) router.use(resource.path, clientContentRouter(resource, guards));
  return router;
};
