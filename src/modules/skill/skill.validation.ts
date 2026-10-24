import { z } from "zod";
import { contentPublishingFields, listQuerySchema, requiredText } from "../../core/validation";

const proficiency = z.coerce
  .number({ error: "Proficiency must be a number." })
  .int("Proficiency must be a whole number.")
  .min(0, "Proficiency must be at least 0.")
  .max(100, "Proficiency must be at most 100.");

export const createSkillSchema = z.object({
  title: requiredText("Title", 100),
  proficiency,
  ...contentPublishingFields,
});

export const updateSkillSchema = createSkillSchema.partial();

export const skillListQuerySchema = listQuerySchema(["sortOrder", "createdAt", "title", "proficiency"] as const);
