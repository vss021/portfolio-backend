import mongoose, { Schema, type Types } from "mongoose";

import { type ContentPublishing, contentPublishingPlugin, serializationPlugin } from "@/shared/database";
import { tenantScopedPlugin } from "@/shared/tenancy";

export interface ITimeline extends ContentPublishing {
  tenantId: Types.ObjectId;
  title: string;
  description: string;
  timeline: { from: string; to?: string };
}

const timelineSchema = new Schema<ITimeline>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    timeline: {
      from: { type: String, required: true, trim: true, maxlength: 30 },
      to: { type: String, trim: true, maxlength: 30 },
    },
  },
  { timestamps: true },
);

timelineSchema.plugin(tenantScopedPlugin);
timelineSchema.plugin(contentPublishingPlugin);
serializationPlugin(timelineSchema);

export const Timeline = mongoose.model<ITimeline>("Timeline", timelineSchema);
