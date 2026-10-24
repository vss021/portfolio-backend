import { v2 as cloudinary, UploadApiOptions } from "cloudinary";
import type { UploadedFile } from "express-fileupload";
import { env } from "../config/env";
import { IMediaFile } from "../core/schemaPlugins";
import { logger } from "../utils/logger";

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});

export type MediaKind = "avatar" | "resume" | "projects" | "skills" | "software-applications";

const TENANT_PREFIX = "tenants/";

/** Every tenant's assets live under their own prefix (plan §1.3-J). */
export const tenantFolder = (tenantId: string, kind: MediaKind) => `${TENANT_PREFIX}${tenantId}/${kind}`;

export const mediaService = {
  async upload(
    file: UploadedFile,
    target: { tenantId: string; kind: MediaKind },
    options: Pick<UploadApiOptions, "resource_type"> = {}
  ): Promise<IMediaFile> {
    const res = await cloudinary.uploader.upload(file.tempFilePath, {
      folder: tenantFolder(target.tenantId, target.kind),
      resource_type: options.resource_type ?? "image",
    });
    return { public_id: res.public_id, url: res.secure_url };
  },

  /**
   * Best-effort delete, called only AFTER the database is consistent.
   * Refuses to delete an asset under another tenant's prefix. Pre-tenancy
   * assets (no `tenants/` prefix) only exist in the migrated first tenant.
   */
  async remove(publicId: string | undefined | null, tenantId: string): Promise<void> {
    if (!publicId) return;
    if (publicId.startsWith(TENANT_PREFIX) && !publicId.startsWith(`${TENANT_PREFIX}${tenantId}/`)) {
      logger.error("Refused cross-tenant media deletion", { publicId, tenantId });
      return;
    }
    try {
      await cloudinary.uploader.destroy(publicId);
    } catch (err) {
      logger.warn(`Failed to delete Cloudinary asset ${publicId}`, { err });
    }
  },

  /** Runs `persist` with freshly uploaded media; rolls the upload back if persisting fails. */
  async withUpload<R>(
    tenantId: string,
    upload: () => Promise<IMediaFile>,
    persist: (media: IMediaFile) => Promise<R>
  ): Promise<R> {
    const media = await upload();
    try {
      return await persist(media);
    } catch (err) {
      await this.remove(media.public_id, tenantId);
      throw err;
    }
  },
};
