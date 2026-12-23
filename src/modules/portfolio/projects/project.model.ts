import mongoose, { Schema, type Types } from "mongoose";

import {
  type ContentPublishing,
  contentPublishingPlugin,
  mediaFileSchema,
  serializationPlugin,
} from "@/shared/database";
import { type MediaFile } from "@/shared/infra/media-storage";
import { tenantScopedPlugin } from "@/shared/tenancy";

export const DEPLOYED_VALUES = ["Yes", "No"] as const;
/** Screenshots shown on the project page, besides the banner. */
export const MAX_GALLERY_IMAGES = 12;
/** Extra banner (cover) images besides the main `projectBanner`; shown first, as a carousel. */
export const MAX_BANNER_IMAGES = 5;

export interface GalleryImage extends MediaFile {
  _id: Types.ObjectId;
}

export interface IProject extends ContentPublishing {
  tenantId: Types.ObjectId;
  title: string;
  slug: string;
  description: string;
  gitRepoLink: string;
  projectLink?: string;
  technologies: string;
  stack: string;
  deployed: (typeof DEPLOYED_VALUES)[number];
  /** The cover: first slide, and the image used on cards and lists. */
  projectBanner: MediaFile;
  /** More banner images after the cover (max MAX_BANNER_IMAGES). */
  banners: GalleryImage[];
  gallery: GalleryImage[];
}

const galleryImageSchema = new Schema<GalleryImage>(
  {
    public_id: { type: String, required: true },
    url: { type: String, required: true },
  },
  { _id: true },
);

const projectSchema = new Schema<IProject>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 100 },
    description: { type: String, required: true, trim: true, maxlength: 10_000 },
    gitRepoLink: { type: String, required: true, trim: true },
    projectLink: { type: String, trim: true },
    technologies: { type: String, required: true, trim: true, maxlength: 1000 },
    stack: { type: String, required: true, trim: true, maxlength: 100 },
    deployed: { type: String, required: true },
    projectBanner: { type: mediaFileSchema, required: true },
    banners: { type: [galleryImageSchema], default: [] },
    gallery: { type: [galleryImageSchema], default: [] },
  },
  { timestamps: true },
);

projectSchema.plugin(tenantScopedPlugin);
projectSchema.plugin(contentPublishingPlugin);
// Slugs are unique per tenant, not globally.
projectSchema.index({ tenantId: 1, slug: 1 }, { unique: true });
serializationPlugin(projectSchema);

export const Project = mongoose.model<IProject>("Project", projectSchema);
