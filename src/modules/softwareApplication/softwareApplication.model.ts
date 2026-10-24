import mongoose, { Schema, Types } from "mongoose";
import {
  IContentPublishing,
  IMediaFile,
  baseSchemaPlugin,
  contentPublishingPlugin,
  mediaFileSchema,
} from "../../core/schemaPlugins";
import { tenantScopedPlugin } from "../../core/tenancy";

export interface ISoftwareApplication extends IContentPublishing {
  tenantId: Types.ObjectId;
  name: string;
  svg: IMediaFile;
}

const softwareApplicationSchema = new Schema<ISoftwareApplication>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    svg: { type: mediaFileSchema, required: true },
  },
  { timestamps: true }
);

softwareApplicationSchema.plugin(tenantScopedPlugin);
softwareApplicationSchema.plugin(contentPublishingPlugin);
baseSchemaPlugin(softwareApplicationSchema);

export const SoftwareApplication = mongoose.model<ISoftwareApplication>(
  "SoftwareApplication",
  softwareApplicationSchema
);
