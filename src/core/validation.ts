import { isValidObjectId } from "mongoose";
import { z } from "zod";
import { CONTENT_STATUS_VALUES } from "../constants/lifecycle";

/**
 * Reusable Zod building blocks. Multipart forms deliver every field as a
 * string, so these helpers trim, coerce and normalise before validating.
 */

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
    .url(`${label} must be a valid URL.`)
    .refine((v) => /^https?:\/\//i.test(v), `${label} must start with http:// or https://.`)
    .max(2048);

/** Optional URL; an empty string is kept so a user can clear the field. */
export const optionalHttpUrl = (label: string) => z.union([z.literal(""), httpUrl(label)]).optional();

/** Publishing fields accepted on every content write (PRD §4.5). */
export const contentPublishingFields = {
  status: z.enum(CONTENT_STATUS_VALUES).optional(),
  sortOrder: z.coerce.number().int().min(0).max(100_000).optional(),
};

/** URL-safe identifier, e.g. project slugs. */
export const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/, "Slug may contain only lowercase letters, numbers and hyphens.");

/** Accepts real booleans (JSON) and "true"/"false" strings (multipart). */
export const formBoolean = z.union([
  z.boolean(),
  z.enum(["true", "false"]).transform((v) => v === "true"),
]);

export const email =z.string().trim().toLowerCase().pipe(z.email("Please provide a valid email."));

export const password = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be at most 128 characters.")
  .regex(/[a-z]/, "Password must contain a lowercase letter.")
  .regex(/[A-Z]/, "Password must contain an uppercase letter.")
  .regex(/\d/, "Password must contain a number.");

/**
 * Standard list query: `?page=1&limit=20&sort=-createdAt&q=react`.
 * `sort` is whitelisted per resource so clients cannot sort on unindexed or
 * private fields.
 */
export const listQuerySchema = <const F extends readonly [string, ...string[]]>(
  sortableFields: F,
  defaults: { limit?: number; sort?: string } = {}
) => {
  const sortValues = sortableFields.flatMap((f) => [f, `-${f}`]) as [string, ...string[]];
  return z.object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(defaults.limit ?? 100),
    sort: z.enum(sortValues).default(defaults.sort ?? `-${sortableFields[0]}`),
    q: z.string().trim().max(100).optional(),
  });
};

export type ListQuery = z.infer<ReturnType<typeof listQuerySchema>>;

/** `"-createdAt"` → `{ createdAt: -1 }` */
export const toSort = (sort: string): Record<string, 1 | -1> =>
  sort.startsWith("-") ? { [sort.slice(1)]: -1 } : { [sort]: 1 };

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Case-insensitive "contains" across the given fields (safe: input is escaped). */
export const buildSearchFilter = (q: string | undefined, fields: readonly string[]) => {
  if (!q) return {};
  const pattern = new RegExp(escapeRegex(q), "i");
  return { $or: fields.map((f) => ({ [f]: pattern })) };
};
