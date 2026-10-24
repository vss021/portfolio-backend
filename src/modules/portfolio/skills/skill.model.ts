import mongoose, { Schema, type Types } from "mongoose";

import {
  type ContentPublishing,
  contentPublishingPlugin,
  mediaFileSchema,
  serializationPlugin,
} from "@/shared/database";
import { type MediaFile } from "@/shared/infra/media-storage";
import { tenantScopedPlugin } from "@/shared/tenancy";

export interface ISkill extends ContentPublishing {
  tenantId: Types.ObjectId;
  title: string;
  proficiency: number;
  svg: MediaFile;
}

const skillSchema = new Schema<ISkill>(
  {
    title: { type: String, required: true, trim: true, maxlength: 100 },
    proficiency: { type: Number, required: true, min: 0, max: 100 },
    svg: { type: mediaFileSchema, required: true },
  },
  { timestamps: true },
);

skillSchema.plugin(tenantScopedPlugin);
skillSchema.plugin(contentPublishingPlugin);
serializationPlugin(skillSchema);

export const Skill = mongoose.model<ISkill>("Skill", skillSchema);
