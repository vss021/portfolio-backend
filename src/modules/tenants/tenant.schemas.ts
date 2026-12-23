import { z } from "zod";

import { formBoolean, listQuerySchema } from "@/shared/validation";

import { TENANT_STATUS_VALUES } from "./tenant.policy";

export const listTenantsSchema = listQuerySchema(["createdAt", "name", "status"] as const, {
  sort: "-createdAt",
  limit: 25,
}).extend({ status: z.enum(TENANT_STATUS_VALUES).optional() });

export const changeTenantStatusSchema = z.object({
  status: z.enum(TENANT_STATUS_VALUES),
  reason: z.string().trim().max(500).optional(),
  publicAccessEnabled: formBoolean.optional(),
});

export const rotateKeySchema = z.object({
  reason: z.string().trim().min(3, "Give a reason for the rotation.").max(500),
});

/** Client Admin rotating their own key: the reason is optional (it goes to the audit log). */
export const rotateOwnKeySchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const keyIdParamSchema = z.object({
  keyId: z.string().regex(/^[a-f0-9]{16}$/, "Invalid key id."),
});

/**
 * Sites allowed to use a key, compared with the browser's Origin header.
 * Each entry is reduced to scheme://host[:port]; an empty list allows any origin.
 */
export const updateKeyOriginsSchema = z.object({
  allowedOrigins: z
    .array(
      z
        .string()
        .trim()
        .refine((v) => {
          try {
            const u = new URL(v);
            return u.protocol === "https:" || u.protocol === "http:";
          } catch {
            return false;
          }
        }, "Use a full origin, like https://example.com.")
        .transform((v) => new URL(v).origin),
    )
    .max(10, "Up to 10 origins.")
    .transform((list) => [...new Set(list)]),
});

/** Client Admin: their own workspace settings. */
export const updateTenantSettingsSchema = z.object({ contactFormEnabled: z.boolean() }).strict();

export type ListTenantsQuery = z.infer<typeof listTenantsSchema>;
export type UpdateTenantSettingsInput = z.infer<typeof updateTenantSettingsSchema>;
export type ChangeTenantStatusInput = z.infer<typeof changeTenantStatusSchema>;
