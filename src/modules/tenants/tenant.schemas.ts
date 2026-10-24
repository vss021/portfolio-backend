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

export type ListTenantsQuery = z.infer<typeof listTenantsSchema>;
export type ChangeTenantStatusInput = z.infer<typeof changeTenantStatusSchema>;
