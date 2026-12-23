import { z } from "zod";

import { listQuerySchema, objectId } from "@/shared/validation";

const isoDate = z.coerce.date({ error: "Invalid date." });

/**
 * `action` matches exactly, or as a prefix when it ends with "." (e.g.
 * `content.` → every content event).
 */
const actionFilter = z
  .string()
  .trim()
  .regex(/^[a-z0-9_.]{1,100}$/, "Invalid action filter.")
  .optional();

const base = listQuerySchema(["createdAt"] as const, { sort: "-createdAt", limit: 25 }).omit({ q: true });

const withDateRange = <S extends z.ZodType<{ from?: Date | undefined; to?: Date | undefined }>>(schema: S) =>
  schema.refine((v) => !v.from || !v.to || v.from.getTime() <= v.to.getTime(), {
    message: '"from" must be before "to".',
    path: ["from"],
  });

export const listPlatformAuditSchema = withDateRange(
  base.extend({
    action: actionFilter,
    tenantId: objectId.optional(),
    actorUserId: objectId.optional(),
    outcome: z.enum(["success", "failure"]).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
  }),
);

export const listTenantAuditSchema = withDateRange(
  base.extend({
    action: actionFilter,
    from: isoDate.optional(),
    to: isoDate.optional(),
  }),
);

export type ListPlatformAuditQuery = z.infer<typeof listPlatformAuditSchema>;
export type ListTenantAuditQuery = z.infer<typeof listTenantAuditSchema>;
