import { z } from "zod";

/**
 * Standard list query: `?page=1&limit=20&sort=-createdAt&q=react`.
 * `sort` is whitelisted per resource so clients cannot sort on unindexed or
 * private fields.
 */
export const listQuerySchema = <const F extends readonly [string, ...string[]]>(
  sortableFields: F,
  defaults: { limit?: number; sort?: string } = {},
) => {
  const sortValues = sortableFields.flatMap((f) => [f, `-${f}`]) as [string, ...string[]];
  return z.object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(defaults.limit ?? 100),
    sort: z.enum(sortValues).default(defaults.sort ?? sortableFields[0]),
    q: z.string().trim().max(100).optional(),
  });
};

export type ListQuery = z.infer<ReturnType<typeof listQuerySchema>>;

/** `"-createdAt"` → `{ createdAt: -1 }` */
export const toSort = (sort: string): Record<string, 1 | -1> =>
  sort.startsWith("-") ? { [sort.slice(1)]: -1 } : { [sort]: 1 };

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Case-insensitive "contains" across the given fields (input is escaped, so safe). */
export const searchFilter = (q: string | undefined, fields: readonly string[]): Record<string, unknown> => {
  if (!q) return {};
  const pattern = new RegExp(escapeRegex(q), "i");
  return { $or: fields.map((f) => ({ [f]: pattern })) };
};
