import { type NextFunction, type Request, type Response } from "express";
import { promises as fs } from "fs";

import { ApiError } from "@/shared/http/api-error";
import { type IncomingFile } from "@/shared/infra/media-storage";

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

export type FileRules = Record<string, FileRule>;

const DEFAULT_MAX_MB = 3;

/** Single file for a field, as a transport-agnostic IncomingFile. Arrays are rejected by validateFiles. */
export const getFile = (req: Pick<Request, "files">, field: string): IncomingFile | undefined => {
  const entry = req.files?.[field];
  return entry && !Array.isArray(entry) ? entry : undefined;
};

/**
 * Declarative per-field file validation: presence, MIME type and size.
 *   validateFiles({ projectBanner: { kind: "image", required: true, maxSizeMB: 5 } })
 */
export const validateFiles =
  (rules: FileRules) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const files = req.files ?? {};

    for (const [field, rule] of Object.entries(rules)) {
      const entry = files[field];
      if (Array.isArray(entry)) return next(ApiError.validation(`Only one file is allowed for "${field}".`));
      if (!entry) {
        if (rule.required) return next(ApiError.validation(`"${field}" file is required.`));
        continue;
      }

      const kind = FILE_KINDS[rule.kind];
      if (!(kind.mimes as readonly string[]).includes(entry.mimetype)) {
        return next(ApiError.validation(`"${field}" must be a ${kind.label}.`));
      }
      const maxMB = rule.maxSizeMB ?? DEFAULT_MAX_MB;
      if (entry.size > maxMB * 1024 * 1024) {
        return next(new ApiError("PAYLOAD_TOO_LARGE", `"${field}" must be smaller than ${maxMB} MB.`));
      }
    }
    next();
  };

/** Deletes express-fileupload temp files once the response is done, success or not. */
export const cleanupTempFiles = (req: Request, res: Response, next: NextFunction): void => {
  res.on("close", () => {
    const files = req.files;
    if (!files) return;
    for (const entry of Object.values(files)) {
      for (const file of Array.isArray(entry) ? entry : [entry]) {
        if (file.tempFilePath) fs.unlink(file.tempFilePath).catch(() => undefined);
      }
    }
  });
  next();
};
