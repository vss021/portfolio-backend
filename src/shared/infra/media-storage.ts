import { type UploadApiOptions, v2 as cloudinary } from "cloudinary";

import { env } from "@/config/env";
import { logger } from "@/shared/infra/logger";

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});

/** Transport-agnostic upload handed from controllers to services. */
export interface IncomingFile {
  tempFilePath: string;
  mimetype: string;
  size: number;
  name: string;
}

/** How a stored asset is referenced from documents. */
export interface MediaFile {
  public_id: string;
  url: string;
}

export type MediaKind =
  "avatar" | "resume" | "projects" | "skills" | "software-applications" | "coding-platforms";

const TENANT_PREFIX = "tenants/";

/** Every tenant's assets live under their own prefix. */
export const tenantFolder = (tenantId: string, kind: MediaKind): string =>
  `${TENANT_PREFIX}${tenantId}/${kind}`;

/**
 * Cloudinary adapter. Upload → persist → delete-old ordering is owned by the
 * callers (see `withUpload`), so the database never points at a missing file.
 */
export const mediaStorage = {
  async upload(
    file: IncomingFile,
    target: { tenantId: string; kind: MediaKind },
    options: Pick<UploadApiOptions, "resource_type"> = {},
  ): Promise<MediaFile> {
    const res = await cloudinary.uploader.upload(file.tempFilePath, {
      folder: tenantFolder(target.tenantId, target.kind),
      resource_type: options.resource_type ?? "image",
    });
    return { public_id: res.public_id, url: res.secure_url };
  },

  /**
   * Best-effort delete, called only after the database is consistent. Refuses
   * assets under another tenant's prefix; pre-tenancy assets (no prefix) only
   * exist in the first, migrated tenant.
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
      logger.warn(`Failed to delete media asset ${publicId}`, { err });
    }
  },

  /** Uploads, runs `persist`, and rolls the upload back if persisting fails. */
  async withUpload<R>(
    tenantId: string,
    upload: () => Promise<MediaFile>,
    persist: (media: MediaFile) => Promise<R>,
  ): Promise<R> {
    const media = await upload();
    try {
      return await persist(media);
    } catch (err) {
      await mediaStorage.remove(media.public_id, tenantId);
      throw err;
    }
  },
};
