import mongoose, { Schema, Types } from "mongoose";
import {
  IContentPublishing,
  IMediaFile,
  baseSchemaPlugin,
  contentPublishingPlugin,
  mediaFileSchema,
} from "../../core/schemaPlugins";
import { tenantScopedPlugin } from "../../core/tenancy";

export interface ISkill extends IContentPublishing {
  tenantId: Types.ObjectId;
  title: string;
  proficiency: number;
  svg: IMediaFile;
}

const skillSchema = new Schema<ISkill>(
  {
    title: { type: String, required: true, trim: true, maxlength: 100 },
    proficiency: { type: Number, required: true, min: 0, max: 100 },
    svg: { type: mediaFileSchema, required: true },
  },
  { timestamps: true }
);

skillSchema.plugin(tenantScopedPlugin);
skillSchema.plugin(contentPublishingPlugin);
baseSchemaPlugin(skillSchema);

export const Skill = mongoose.model<ISkill>("Skill", skillSchema);
