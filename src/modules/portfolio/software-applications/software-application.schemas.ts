import { z } from "zod";

import { contentPublishingFields, listQuerySchema, requiredText } from "@/shared/validation";

export const createSoftwareApplicationSchema = z.object({
  name: requiredText("Application name", 100),
  ...contentPublishingFields,
});

export const updateSoftwareApplicationSchema = createSoftwareApplicationSchema.partial();

export const listSoftwareApplicationsSchema = listQuerySchema(["sortOrder", "createdAt", "name"] as const);
