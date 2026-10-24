import { isValidObjectId } from "mongoose";
import { z } from "zod";

import { CONTENT_STATUS_VALUES } from "@/shared/database/plugins/content-publishing.plugin";

/*
 * Reusable Zod building blocks. Multipart forms deliver every field as a
 * string, so these helpers trim, coerce and normalise before validating.
 */

export const isObjectId = (value: string): boolean => isValidObjectId(value);

export const objectId = z
  .string()
  .trim()
  .refine((v) => isValidObjectId(v), { message: "Invalid ID format." });

export const idParamSchema = z.object({ id: objectId });

export const requiredText = (label: string, max: number, min = 1) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(min, min === 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`)
    .max(max, `${label} must be at most ${max} characters.`);

export const httpUrl = (label: string) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .max(2048)
    .pipe(z.url({ protocol: /^https?$/, error: `${label} must be a valid http(s) URL.` }));

/** Optional URL; an empty string is kept so a user can clear the field. */
export const optionalHttpUrl = (label: string) => z.union([z.literal(""), httpUrl(label)]).optional();

export const email = z.string().trim().toLowerCase().pipe(z.email("Please provide a valid email."));

export const optionalEmail = z.union([z.literal(""), email]).optional();

export const password = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be at most 128 characters.")
  .regex(/[a-z]/, "Password must contain a lowercase letter.")
  .regex(/[A-Z]/, "Password must contain an uppercase letter.")
  .regex(/\d/, "Password must contain a number.");

/** Accepts real booleans (JSON) and "true"/"false" strings (multipart). */
export const formBoolean = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);

/** URL-safe identifier, e.g. project slugs. */
export const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/,
    "Slug may contain only lowercase letters, numbers and hyphens.",
  );

/** Publishing fields accepted on every content write. */
export const contentPublishingFields = {
  status: z.enum(CONTENT_STATUS_VALUES).optional(),
  sortOrder: z.coerce.number().int().min(0).max(100_000).optional(),
};
