import { z } from "zod";

import { contentPublishingFields, listQuerySchema, optionalHttpUrl, requiredText } from "@/shared/validation";

import { TIMELINE_KINDS } from "./timeline.model";

// Free-form on purpose ("2021", "Jan 2021", "Present"), but bounded.
export const createTimelineSchema = z.object({
  kind: z.enum(TIMELINE_KINDS).default("experience"),
  title: requiredText("Title", 200),
  /** Company or institution; "" clears it. */
  organization: z.string().trim().max(200, "Organization must be at most 200 characters.").optional(),
  organizationUrl: optionalHttpUrl("Website"),
  description: requiredText("Description", 5000),
  from: requiredText("From", 30),
  to: z.string().trim().max(30, "To must be at most 30 characters.").optional(),
  ...contentPublishingFields,
});

// No defaults on update: a partial update must not reset `kind`.
export const updateTimelineSchema = createTimelineSchema.extend({ kind: z.enum(TIMELINE_KINDS) }).partial();

export const listTimelinesSchema = listQuerySchema(["sortOrder", "createdAt", "title"] as const);
