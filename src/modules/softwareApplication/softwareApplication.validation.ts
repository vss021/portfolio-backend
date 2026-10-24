import { z } from "zod";
import { contentPublishingFields, listQuerySchema, requiredText } from "../../core/validation";

export const createApplicationSchema = z.object({
  name: requiredText("Application name", 100),
  ...contentPublishingFields,
});

export const updateApplicationSchema = createApplicationSchema.partial();

export const applicationListQuerySchema = listQuerySchema(["sortOrder", "createdAt", "name"] as const);
