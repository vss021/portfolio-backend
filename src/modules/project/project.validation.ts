import { z } from "zod";
import {
  contentPublishingFields,
  httpUrl,
  listQuerySchema,
  optionalHttpUrl,
  requiredText,
  slug,
} from "../../core/validation";
import { DEPLOYED_VALUES } from "./project.model";

export const createProjectSchema = z.object({
  title: requiredText("Title", 200, 2),
  slug: slug.optional(),
  description: requiredText("Description", 10_000, 10),
  gitRepoLink: httpUrl("Git repo link"),
  projectLink: optionalHttpUrl("Project link"),
  technologies: requiredText("Technologies", 1000),
  stack: requiredText("Stack", 100),
  deployed: z.enum(DEPLOYED_VALUES, { error: 'Deployed must be "Yes" or "No".' }),
  ...contentPublishingFields,
});

export const updateProjectSchema = createProjectSchema.partial();

export const projectListQuerySchema = listQuerySchema(["sortOrder", "createdAt", "title", "updatedAt"] as const);
