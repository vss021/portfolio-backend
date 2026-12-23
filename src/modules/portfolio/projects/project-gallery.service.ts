import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";
import { type IncomingFile, type MediaFile, mediaStorage } from "@/shared/infra/media-storage";
import { type TenantContext } from "@/shared/tenancy";

import { MAX_BANNER_IMAGES, MAX_GALLERY_IMAGES } from "./project.model";
import { projectService } from "./project.service";

const repo = projectService.repo;

const emit = (
  type: string,
  ctx: TenantContext,
  actor: Actor,
  id: string,
  metadata: Record<string, string | number | boolean | null>,
) => eventBus.publish({ type, actor, tenantId: ctx.tenantId, target: { type: "Project", id }, metadata });

interface CollectionConfig {
  field: "gallery" | "banners";
  max: number;
  /** "image" / "banner image", for messages. */
  noun: string;
  events: { added: string; removed: string };
}

/**
 * An ordered list of images on a project (the gallery, or extra banners).
 * Images can be added in batches at any time, up to `max`, and removed one by
 * one. Uploads are all-or-nothing: if any upload or the save fails, nothing is kept.
 */
const imageCollection = ({ field, max, noun, events }: CollectionConfig) => ({
  async add(ctx: TenantContext, id: string, files: IncomingFile[], actor: Actor) {
    const project = await repo.findById(ctx, id, field);
    if (!project) throw ApiError.notFound("Project");

    const room = max - project[field].length;
    if (files.length > room) {
      throw ApiError.validation(
        room > 0
          ? `You can add ${room} more ${noun}${room === 1 ? "" : "s"} (a project holds up to ${max}).`
          : `This project already has ${max} ${noun}s. Remove one to add another.`,
      );
    }

    const uploaded: MediaFile[] = [];
    try {
      for (const file of files) {
        uploaded.push(await mediaStorage.upload(file, { tenantId: ctx.tenantId, kind: "projects" }));
      }
      const saved = await repo.updateById(ctx, id, { $push: { [field]: { $each: uploaded } } });
      if (!saved) throw ApiError.notFound("Project");
    } catch (err) {
      await Promise.all(uploaded.map((media) => mediaStorage.remove(media.public_id, ctx.tenantId)));
      throw err;
    }

    await emit(events.added, ctx, actor, id, { count: uploaded.length });
    return projectService.getById(ctx, id, { publicOnly: false });
  },

  async remove(ctx: TenantContext, id: string, imageId: string, actor: Actor) {
    const project = await repo.findById(ctx, id, field);
    if (!project) throw ApiError.notFound("Project");
    const image = project[field].find((g) => String(g._id) === imageId);
    if (!image) throw ApiError.notFound("Image");

    await repo.updateById(ctx, id, { $pull: { [field]: { _id: image._id } } });
    // After the database no longer points at it.
    await mediaStorage.remove(image.public_id, ctx.tenantId);
    await emit(events.removed, ctx, actor, id, { count: 1 });
    return projectService.getById(ctx, id, { publicOnly: false });
  },
});

/** Project screenshots shown under the banner. */
export const projectGallery = imageCollection({
  field: "gallery",
  max: MAX_GALLERY_IMAGES,
  noun: "image",
  events: { added: "project.images_added", removed: "project.image_removed" },
});

/** Extra banner images shown after the cover (`projectBanner`), as a carousel. */
export const projectBanners = {
  ...imageCollection({
    field: "banners",
    max: MAX_BANNER_IMAGES,
    noun: "banner image",
    events: { added: "project.banners_added", removed: "project.banner_removed" },
  }),

  /**
   * Makes an extra banner the cover. The two swap places: the old cover takes
   * the chosen banner's slot, so no file is uploaded or deleted.
   */
  async setCover(ctx: TenantContext, id: string, imageId: string, actor: Actor) {
    const project = await repo.findById(ctx, id, "projectBanner banners");
    if (!project) throw ApiError.notFound("Project");
    const index = project.banners.findIndex((b) => String(b._id) === imageId);
    if (index === -1) throw ApiError.notFound("Image");

    const chosen = project.banners[index]!;
    const oldCover = project.projectBanner;
    const banners = project.banners.map((b, i) =>
      i === index ? { _id: b._id, public_id: oldCover.public_id, url: oldCover.url } : b,
    );
    await repo.updateById(ctx, id, {
      $set: { projectBanner: { public_id: chosen.public_id, url: chosen.url }, banners },
    });

    await emit("project.cover_changed", ctx, actor, id, {});
    return projectService.getById(ctx, id, { publicOnly: false });
  },
};
