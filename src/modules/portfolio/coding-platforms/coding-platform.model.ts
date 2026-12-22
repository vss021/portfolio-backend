import mongoose, { Schema, type Types } from "mongoose";

import {
  type ContentPublishing,
  contentPublishingPlugin,
  mediaFileSchema,
  serializationPlugin,
} from "@/shared/database";
import { type MediaFile } from "@/shared/infra/media-storage";
import { tenantScopedPlugin } from "@/shared/tenancy";

/** A competitive-programming / practice profile (LeetCode, GeeksforGeeks, …). */
export interface ICodingPlatform extends ContentPublishing {
  tenantId: Types.ObjectId;
  name: string;
  profileUrl: string;
  /** Short stat shown under the name, e.g. "700+ problems solved". */
  highlight?: string;
  description?: string;
  icon: MediaFile;
}

const codingPlatformSchema = new Schema<ICodingPlatform>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    profileUrl: { type: String, required: true, trim: true },
    highlight: { type: String, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 300 },
    icon: { type: mediaFileSchema, required: true },
  },
  { timestamps: true },
);

codingPlatformSchema.plugin(tenantScopedPlugin);
codingPlatformSchema.plugin(contentPublishingPlugin);
serializationPlugin(codingPlatformSchema);

export const CodingPlatform = mongoose.model<ICodingPlatform>("CodingPlatform", codingPlatformSchema);
