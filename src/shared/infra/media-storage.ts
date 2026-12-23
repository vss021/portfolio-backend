import { type UploadApiOptions, v2 as cloudinary } from "cloudinary";

import { env } from "@/config/env";
import { ApiError } from "@/shared/http/api-error";
import { logger } from "@/shared/infra/logger";

/** Turns a provider rejection (Error, `{ error: {...} }` or anything else) into a loggable summary. */
const describeProviderError = (err: unknown): { message: string; httpCode?: number } => {
  if (err instanceof Error) return { message: err.message };
  const inner = (err as { error?: { message?: unknown; http_code?: unknown } } | null)?.error;
  return {
    message: typeof inner?.message === "string" ? inner.message : "Unknown storage error",
    ...(typeof inner?.http_code === "number" && { httpCode: inner.http_code }),
  };
};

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
    try {
      const res = await cloudinary.uploader.upload(file.tempFilePath, {
        folder: tenantFolder(target.tenantId, target.kind),
        resource_type: options.resource_type ?? "image",
      });
      return { public_id: res.public_id, url: res.secure_url };
    } catch (err) {
      // The SDK rejects with plain objects ({ error: { message, http_code } }), not Errors.
      const cause = describeProviderError(err);
      logger.error("Media upload failed", { kind: target.kind, tenantId: target.tenantId, cause });
      throw new ApiError("STORAGE_UNAVAILABLE", "The file could not be stored right now. Please try again.");
    }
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
