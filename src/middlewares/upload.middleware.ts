import { promises as fs } from "fs";
import { NextFunction, Request, Response } from "express";
import type { FileArray, UploadedFile } from "express-fileupload";
import { ApiError } from "../utils/ApiError";

const FILE_KINDS = {
  image: {
    mimes: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"],
    label: "PNG, JPEG, WEBP, GIF or AVIF image",
  },
  icon: {
    mimes: ["image/svg+xml", "image/png", "image/jpeg", "image/webp"],
    label: "SVG, PNG, JPEG or WEBP image",
  },
  document: {
    mimes: [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "image/png",
      "image/jpeg",
    ],
    label: "PDF, DOC, DOCX, PNG or JPEG file",
  },
} as const;

export interface FileRule {
  kind: keyof typeof FILE_KINDS;
  required?: boolean;
  maxSizeMB?: number;
}

/** Returns a single file for a field; multi-file submissions are rejected. */
export const getFile = (req: Pick<Request, "files">, field: string): UploadedFile | undefined => {
  const file = (req.files as FileArray | null | undefined)?.[field];
  return Array.isArray(file) ? undefined : file;
};

/**
 * Declarative per-field file validation: presence, type and size.
 * Example: `validateFiles({ projectBanner: { kind: "image", required: true } })`
 */
export const validateFiles =
  (rules: Record<string, FileRule>) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const files = (req.files ?? {}) as FileArray;

    for (const [field, rule] of Object.entries(rules)) {
      const entry = files[field];

      if (Array.isArray(entry)) {
        return next(ApiError.badRequest(`Only one file is allowed for "${field}".`));
      }
      if (!entry) {
        if (rule.required) return next(ApiError.badRequest(`"${field}" file is required.`));
        continue;
      }

      const kind = FILE_KINDS[rule.kind];
      if (!(kind.mimes as readonly string[]).includes(entry.mimetype)) {
        return next(ApiError.badRequest(`"${field}" must be a ${kind.label}.`));
      }
      const maxBytes = (rule.maxSizeMB ?? 3) * 1024 * 1024;
      if (entry.size > maxBytes) {
        return next(ApiError.badRequest(`"${field}" must be smaller than ${rule.maxSizeMB ?? 3} MB.`));
      }
    }
    next();
  };

/** Deletes express-fileupload temp files once the response is done. */
export const cleanupTempFiles = (req: Request, res: Response, next: NextFunction): void => {
  res.on("close", () => {
    const files = req.files as FileArray | null | undefined;
    if (!files) return;
    for (const entry of Object.values(files)) {
      for (const f of Array.isArray(entry) ? entry : [entry]) {
        if (f.tempFilePath) fs.unlink(f.tempFilePath).catch(() => undefined);
      }
    }
  });
  next();
};
