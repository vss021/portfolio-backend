import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";
import { type IncomingFile, type MediaFile, mediaStorage } from "@/shared/infra/media-storage";
import { type TenantContext } from "@/shared/tenancy";

import { MAX_GALLERY_IMAGES } from "./project.model";
import { projectService } from "./project.service";

const repo = projectService.repo;

const emit = (type: string, ctx: TenantContext, actor: Actor, id: string, count: number) =>
  eventBus.publish({
    type,
    actor,
    tenantId: ctx.tenantId,
    target: { type: "Project", id },
    metadata: { count },
  });

/**
 * A project's image gallery (besides its banner). Images can be added in
 * batches at any time, up to MAX_GALLERY_IMAGES, and removed one by one.
 */
export const projectGallery = {
  async add(ctx: TenantContext, id: string, files: IncomingFile[], actor: Actor) {
    const project = await repo.findById(ctx, id, "gallery");
    if (!project) throw ApiError.notFound("Project");

    const room = MAX_GALLERY_IMAGES - project.gallery.length;
    if (files.length > room) {
      throw ApiError.validation(
        room > 0
          ? `You can add ${room} more image${room === 1 ? "" : "s"} (a project holds up to ${MAX_GALLERY_IMAGES}).`
          : `This project already has ${MAX_GALLERY_IMAGES} images. Remove one to add another.`,
      );
    }

    // Upload all first; if any upload or the save fails, nothing is kept.
    const uploaded: MediaFile[] = [];
    try {
      for (const file of files) {
        uploaded.push(await mediaStorage.upload(file, { tenantId: ctx.tenantId, kind: "projects" }));
      }
      const saved = await repo.updateById(ctx, id, { $push: { gallery: { $each: uploaded } } });
      if (!saved) throw ApiError.notFound("Project");
    } catch (err) {
      await Promise.all(uploaded.map((media) => mediaStorage.remove(media.public_id, ctx.tenantId)));
      throw err;
    }

    await emit("project.images_added", ctx, actor, id, uploaded.length);
    return projectService.getById(ctx, id, { publicOnly: false });
  },

  async remove(ctx: TenantContext, id: string, imageId: string, actor: Actor) {
    const project = await repo.findById(ctx, id, "gallery");
    if (!project) throw ApiError.notFound("Project");
    const image = project.gallery.find((g) => String(g._id) === imageId);
    if (!image) throw ApiError.notFound("Image");

    await repo.updateById(ctx, id, { $pull: { gallery: { _id: image._id } } });
    // After the database no longer points at it.
    await mediaStorage.remove(image.public_id, ctx.tenantId);
    await emit("project.image_removed", ctx, actor, id, 1);
    return projectService.getById(ctx, id, { publicOnly: false });
  },
};
