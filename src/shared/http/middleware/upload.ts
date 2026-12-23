import { type NextFunction, type Request, type RequestHandler, type Response, Router } from "express";
import fileUpload from "express-fileupload";
import { promises as fs } from "fs";
import os from "os";

import { ApiError } from "@/shared/http/api-error";
import { type IncomingFile } from "@/shared/infra/media-storage";

/** Largest file any rule accepts (profile avatar/resume). Per-rule limits are checked by validateFiles. */
export const MAX_UPLOAD_MB = 10;
/** Enough for a full project gallery batch (see MAX_GALLERY_IMAGES). */
const MAX_FILES_PER_REQUEST = 12;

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

const DEFAULT_MAX_MB = MAX_UPLOAD_MB;

// ── Content sniffing ────────────────────────────────────────────────────────
// The client-declared MIME type is not trusted: the first bytes must match it.

const ascii = (head: Buffer, start: number, text: string) =>
  head.subarray(start, start + text.length).toString("latin1") === text;
const bytes = (head: Buffer, sig: number[], start = 0) => sig.every((b, i) => head[start + i] === b);

const SIGNATURES: Record<string, (head: Buffer) => boolean> = {
  "image/png": (h) => bytes(h, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/jpeg": (h) => bytes(h, [0xff, 0xd8, 0xff]),
  "image/gif": (h) => ascii(h, 0, "GIF87a") || ascii(h, 0, "GIF89a"),
  "image/webp": (h) => ascii(h, 0, "RIFF") && ascii(h, 8, "WEBP"),
  "image/avif": (h) => ascii(h, 4, "ftyp") && ["avif", "avis", "mif1"].some((b) => ascii(h, 8, b)),
  "application/pdf": (h) => ascii(h, 0, "%PDF-"),
  "application/msword": (h) => bytes(h, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (h) =>
    bytes(h, [0x50, 0x4b, 0x03, 0x04]),
};

/** Markup that can execute script or pull in other content when an SVG is opened directly. */
const UNSAFE_SVG = [
  /<script[\s>/]/i,
  /<foreignObject[\s>/]/i,
  /<(iframe|embed|object)[\s>/]/i,
  /\son[a-z]+\s*=/i,
  /(java|vb)script\s*:/i,
  /<!ENTITY/i,
];

const readHead = async (path: string, length: number): Promise<Buffer> => {
  const handle = await fs.open(path, "r");
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};

/** Returns why a file's content does not match its declared type or is unsafe; undefined when fine. */
export const sniffFile = async (
  file: Pick<IncomingFile, "tempFilePath" | "mimetype">,
): Promise<string | undefined> => {
  if (file.mimetype === "image/svg+xml") {
    const text = (await fs.readFile(file.tempFilePath)).toString("utf8");
    if (!/<svg[\s>]/i.test(text)) return "is not a valid SVG image";
    if (UNSAFE_SVG.some((re) => re.test(text))) return "contains scripts or embedded content";
    return undefined;
  }
  const check = SIGNATURES[file.mimetype];
  if (!check) return "has an unsupported type";
  return check(await readHead(file.tempFilePath, 16)) ? undefined : "does not match its file type";
};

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

/** MIME type, size and content check for one file; returns the error to report, if any. */
const checkFile = async (
  label: string,
  file: IncomingFile,
  rule: FileRule,
): Promise<ApiError | undefined> => {
  const kind = FILE_KINDS[rule.kind];
  if (!(kind.mimes as readonly string[]).includes(file.mimetype)) {
    return ApiError.validation(`${label} must be a ${kind.label}.`);
  }
  const maxMB = rule.maxSizeMB ?? DEFAULT_MAX_MB;
  if (file.size > maxMB * 1024 * 1024) {
    return new ApiError("PAYLOAD_TOO_LARGE", `${label} must be smaller than ${maxMB} MB.`);
  }
  const problem = await sniffFile(file);
  return problem ? ApiError.validation(`${label} ${problem}.`) : undefined;
};

/** Runs an async file check as Express middleware. */
const asyncCheck =
  (run: (req: Request) => Promise<ApiError | undefined>): RequestHandler =>
  (req, _res, next) => {
    run(req).then((error) => next(error), next);
  };

/**
 * A field that takes several files at once (e.g. a project's gallery):
 * at least one, at most `max`, each with the given type, size and content.
 */
export const validateFileList = (field: string, rule: FileRule & { max: number }): RequestHandler =>
  asyncCheck(async (req) => {
    const files = getFiles(req, field);
    if (!files.length) return ApiError.validation(`Choose at least one file for "${field}".`);
    if (files.length > rule.max) return ApiError.validation(`Upload at most ${rule.max} files at a time.`);
    for (const file of files) {
      const error = await checkFile(`"${file.name}"`, file, rule);
      if (error) return error;
    }
    return undefined;
  });

/**
 * Declarative per-field file validation: presence, MIME type, size and content.
 *   validateFiles({ projectBanner: { kind: "image", required: true, maxSizeMB: 5 } })
 */
export const validateFiles = (rules: FileRules): RequestHandler =>
  asyncCheck(async (req) => {
    const files = req.files ?? {};
    for (const [field, rule] of Object.entries(rules)) {
      const entry = files[field];
      if (Array.isArray(entry)) return ApiError.validation(`Only one file is allowed for "${field}".`);
      if (!entry) {
        if (rule.required) return ApiError.validation(`"${field}" file is required.`);
        continue;
      }
      const error = await checkFile(`"${field}"`, entry, rule);
      if (error) return error;
    }
    return undefined;
  });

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

/** express-fileupload configured for this API: temp files on disk, hard caps. */
export const parseMultipart = (): RequestHandler =>
  fileUpload({
    useTempFiles: true,
    tempFileDir: os.tmpdir(),
    limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: MAX_FILES_PER_REQUEST, fields: 30 },
    abortOnLimit: true,
    responseOnLimit: JSON.stringify({
      success: false,
      code: "PAYLOAD_TOO_LARGE",
      message: `File is too large (max ${MAX_UPLOAD_MB} MB).`,
    }),
    safeFileNames: true,
    preserveExtension: 4,
  });

/**
 * Multipart bodies are expensive (files are written to disk), so they are parsed only:
 *  - on paths that accept uploads (`accepts`); anywhere else → 415 without reading the body;
 *  - after `before` (origin check + authentication) has passed, so anonymous or
 *    cross-site requests never get temp files written.
 * Non-multipart requests pass straight through.
 */
export const multipartGate = (opts: {
  accepts: (path: string) => boolean;
  before: RequestHandler[];
  after?: RequestHandler[];
}): RequestHandler => {
  const chain = Router().use(...opts.before, parseMultipart(), cleanupTempFiles, ...(opts.after ?? []));
  return (req, res, next) => {
    if (!req.is("multipart/form-data")) return next();
    if (!opts.accepts(req.path)) {
      return next(new ApiError("UNSUPPORTED_MEDIA_TYPE", "File uploads are not accepted on this endpoint."));
    }
    chain(req, res, next);
  };
};
