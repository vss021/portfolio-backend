import crypto from "crypto";
import { createContentService } from "../../core/contentService";
import { TenantContext } from "../../core/tenancy";
import { ApiError } from "../../utils/ApiError";
import { IProject, Project } from "./project.model";

export const slugify = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "project";

const isTaken = (ctx: TenantContext, slug: string, exceptId?: string) =>
  projectService.repo.exists(ctx, { slug, ...(exceptId && { _id: { $ne: exceptId } }) });

/** First free slug within the tenant: `my-app`, `my-app-2`, … */
const uniqueSlug = async (ctx: TenantContext, base: string): Promise<string> => {
  for (let n = 1; n <= 20; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (!(await isTaken(ctx, candidate))) return candidate;
  }
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
};

export const projectService = createContentService<IProject>(Project, {
  label: "Project",
  searchFields: ["title", "technologies", "stack"],
  publicSelect:
    "title slug description gitRepoLink projectLink technologies stack deployed projectBanner.url sortOrder publishedAt createdAt",
  media: { field: "projectBanner", kind: "projects" },

  async prepareCreate(ctx, input) {
    if (input.slug) {
      if (await isTaken(ctx, input.slug as string)) throw ApiError.conflict("A project with this slug already exists.");
      return input;
    }
    return { ...input, slug: await uniqueSlug(ctx, slugify(String(input.title))) };
  },

  // Slugs are stable: renaming a project does not change its public URL.
  async prepareUpdate(ctx, input, id) {
    if (input.slug && (await isTaken(ctx, input.slug as string, id))) {
      throw ApiError.conflict("A project with this slug already exists.");
    }
    return input;
  },
});
