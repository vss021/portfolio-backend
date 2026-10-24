import { z } from "zod";
import { contentPublishingFields, listQuerySchema, requiredText } from "../../core/validation";

// Free-form on purpose ("2021", "Jan 2021", "Present"), but bounded.
export const createTimelineSchema = z.object({
  title: requiredText("Title", 200),
  description: requiredText("Description", 5000),
  from: requiredText("From", 30),
  to: z.string().trim().max(30, "To must be at most 30 characters.").optional(),
  ...contentPublishingFields,
});

export const updateTimelineSchema = createTimelineSchema.partial();

export const timelineListQuerySchema = listQuerySchema(["sortOrder", "createdAt", "title"] as const);
