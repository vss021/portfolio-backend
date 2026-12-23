import crypto from "crypto";

import { ApiError } from "@/shared/http";
import { type TenantContext } from "@/shared/tenancy";

import { createContentService } from "../content/content.service";
import { type IProject, Project } from "./project.model";

/** "📚 My App!" → "my-app" */
export const slugify = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "project";

const MAX_SUFFIX_ATTEMPTS = 20;

export const projectService = createContentService<IProject>(Project, {
  label: "Project",
  searchFields: ["title", "technologies", "stack"],
  publicSelect:
    "title slug description gitRepoLink projectLink technologies stack deployed projectBanner.url banners.url gallery.url sortOrder publishedAt createdAt",
  media: { field: "projectBanner", kind: "projects" },
  extraMediaIds: (doc) => {
    const { banners = [], gallery = [] } = doc as Partial<IProject>;
    return [...banners, ...gallery].map((image) => image.public_id);
  },

  async prepareCreate(ctx, input) {
    if (typeof input.slug === "string") {
      await assertSlugFree(ctx, input.slug);
      return input;
    }
    return { ...input, slug: await firstFreeSlug(ctx, slugify(String(input.title))) };
  },

  // Slugs are stable: renaming a project does not change its public URL.
  async prepareUpdate(ctx, input, id) {
    if (typeof input.slug === "string") await assertSlugFree(ctx, input.slug, id);
    return input;
  },
});

const isSlugTaken = (ctx: TenantContext, slug: string, exceptId?: string) =>
  projectService.repo.exists(ctx, { slug, ...(exceptId && { _id: { $ne: exceptId } }) });

async function assertSlugFree(ctx: TenantContext, slug: string, exceptId?: string): Promise<void> {
  if (await isSlugTaken(ctx, slug, exceptId)) {
    throw ApiError.conflict("A project with this slug already exists.");
  }
}

/** First free slug within the tenant: `my-app`, `my-app-2`, … */
async function firstFreeSlug(ctx: TenantContext, base: string): Promise<string> {
  for (let n = 1; n <= MAX_SUFFIX_ATTEMPTS; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (!(await isSlugTaken(ctx, candidate))) return candidate;
  }
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}
