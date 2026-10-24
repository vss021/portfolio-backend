import mongoose, { Schema, type Types } from "mongoose";

import {
  type ContentPublishing,
  contentPublishingPlugin,
  mediaFileSchema,
  serializationPlugin,
} from "@/shared/database";
import { type MediaFile } from "@/shared/infra/media-storage";
import { tenantScopedPlugin } from "@/shared/tenancy";

export interface ISoftwareApplication extends ContentPublishing {
  tenantId: Types.ObjectId;
  name: string;
  svg: MediaFile;
}

const softwareApplicationSchema = new Schema<ISoftwareApplication>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    svg: { type: mediaFileSchema, required: true },
  },
  { timestamps: true },
);

softwareApplicationSchema.plugin(tenantScopedPlugin);
softwareApplicationSchema.plugin(contentPublishingPlugin);
serializationPlugin(softwareApplicationSchema);

export const SoftwareApplication = mongoose.model<ISoftwareApplication>(
  "SoftwareApplication",
  softwareApplicationSchema,
);
