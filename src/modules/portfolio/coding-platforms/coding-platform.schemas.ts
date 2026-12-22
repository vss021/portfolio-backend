import { z } from "zod";

import { contentPublishingFields, httpUrl, listQuerySchema, requiredText } from "@/shared/validation";

export const createCodingPlatformSchema = z.object({
  name: requiredText("Platform name", 100),
  profileUrl: httpUrl("Profile URL"),
  highlight: z.string().trim().max(60, "Highlight must be at most 60 characters.").optional(),
  description: z.string().trim().max(300, "Description must be at most 300 characters.").optional(),
  ...contentPublishingFields,
});

export const updateCodingPlatformSchema = createCodingPlatformSchema.partial();

export const listCodingPlatformsSchema = listQuerySchema(["sortOrder", "createdAt", "name"] as const);
