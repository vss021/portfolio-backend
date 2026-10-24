import mongoose, { Schema, Types } from "mongoose";
import {
  IContentPublishing,
  IMediaFile,
  baseSchemaPlugin,
  contentPublishingPlugin,
  mediaFileSchema,
} from "../../core/schemaPlugins";
import { tenantScopedPlugin } from "../../core/tenancy";

export const DEPLOYED_VALUES = ["Yes", "No"] as const;

export interface IProject extends IContentPublishing {
  tenantId: Types.ObjectId;
  title: string;
  slug: string;
  description: string;
  gitRepoLink: string;
  projectLink?: string;
  technologies: string;
  stack: string;
  deployed: (typeof DEPLOYED_VALUES)[number];
  projectBanner: IMediaFile;
}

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
  },
  { timestamps: true }
);

projectSchema.plugin(tenantScopedPlugin);
projectSchema.plugin(contentPublishingPlugin);
// Slugs are unique per tenant, not globally (PRD §5.6).
projectSchema.index({ tenantId: 1, slug: 1 }, { unique: true });
baseSchemaPlugin(projectSchema);

export const Project = mongoose.model<IProject>("Project", projectSchema);
