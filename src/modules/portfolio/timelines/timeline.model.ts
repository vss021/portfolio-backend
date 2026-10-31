import mongoose, { Schema, type Types } from "mongoose";

import { type ContentPublishing, contentPublishingPlugin, serializationPlugin } from "@/shared/database";
import { tenantScopedPlugin } from "@/shared/tenancy";

/** What an entry is about; decides the labels (company vs institution) and the portfolio group. */
export const TIMELINE_KINDS = ["experience", "education"] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

export interface ITimeline extends ContentPublishing {
  tenantId: Types.ObjectId;
  kind: TimelineKind;
  /** Role (experience) or degree / course (education). */
  title: string;
  /** Company (experience) or institution (education). */
  organization?: string;
  organizationUrl?: string;
  description: string;
  timeline: { from: string; to?: string };
}

const timelineSchema = new Schema<ITimeline>(
  {
    // Entries created before kinds existed read as experience.
    kind: { type: String, enum: TIMELINE_KINDS, default: "experience" },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    organization: { type: String, trim: true, maxlength: 200 },
    organizationUrl: { type: String, trim: true, maxlength: 2048 },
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
