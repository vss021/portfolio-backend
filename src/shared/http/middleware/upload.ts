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

const DEFAULT_MAX_MB = 10;

/** Single file for a field, as a transport-agnostic IncomingFile. Arrays are rejected by validateFiles. */
export const getFile = (req: Pick<Request, "files">, field: string): IncomingFile | undefined => {
  const entry = req.files?.[field];
  return entry && !Array.isArray(entry) ? entry : undefined;
};

/** Every file sent under one field (one or many), as IncomingFiles. */
export const getFiles = (req: Pick<Request, "files">, field: string): IncomingFile[] => {
  const entry = req.files?.[field];
  if (!entry) return [];
  return Array.isArray(entry) ? entry : [entry];
};

/** MIME type and size check for one file; returns the error to report, if any. */
const checkFile = (label: string, file: IncomingFile, rule: FileRule): ApiError | undefined => {
  const kind = FILE_KINDS[rule.kind];
  if (!(kind.mimes as readonly string[]).includes(file.mimetype)) {
    return ApiError.validation(`${label} must be a ${kind.label}.`);
  }
  const maxMB = rule.maxSizeMB ?? DEFAULT_MAX_MB;
  if (file.size > maxMB * 1024 * 1024) {
    return new ApiError("PAYLOAD_TOO_LARGE", `${label} must be smaller than ${maxMB} MB.`);
  }
  return undefined;
};

/**
 * A field that takes several files at once (e.g. a project's gallery):
 * at least one, at most `max`, each with the given type and size.
 */
export const validateFileList =
  (field: string, rule: FileRule & { max: number }) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const files = getFiles(req, field);
    if (!files.length) return next(ApiError.validation(`Choose at least one file for "${field}".`));
    if (files.length > rule.max) {
      return next(ApiError.validation(`Upload at most ${rule.max} files at a time.`));
    }
    for (const file of files) {
      const error = checkFile(`"${file.name}"`, file, rule);
      if (error) return next(error);
    }
    next();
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

      const error = checkFile(`"${field}"`, entry, rule);
      if (error) return next(error);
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
