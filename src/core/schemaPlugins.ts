import { Schema } from "mongoose";
import { CONTENT_STATUS, CONTENT_STATUS_VALUES, ContentStatus } from "../constants/lifecycle";

/** Shape every Cloudinary-backed file is stored in. */
export interface IMediaFile {
  public_id: string;
  url: string;
}

export const mediaFileSchema = new Schema<IMediaFile>(
  {
    public_id: { type: String, required: true },
    url: { type: String, required: true },
  },
  { _id: false }
);

/**
 * Publishing fields shared by all portfolio content (PRD §4.5, FR-035).
 * Public endpoints filter `status: "published"`; `sortOrder` drives manual ordering.
 */
export const contentPublishingPlugin = (schema: Schema): void => {
  schema.add({
    status: { type: String, enum: CONTENT_STATUS_VALUES, default: CONTENT_STATUS.DRAFT },
    sortOrder: { type: Number, default: 0 },
    publishedAt: { type: Date },
  });
  // Public listing shape: tenant → published → manual order → newest.
  schema.index({ tenantId: 1, status: 1, sortOrder: 1, createdAt: -1 });
  // Dashboard listing shape.
  schema.index({ tenantId: 1, createdAt: -1 });
};

export interface IContentPublishing {
  status: ContentStatus;
  sortOrder: number;
  publishedAt?: Date;
}

/**
 * Applied to every schema: hides internal fields when a hydrated document is
 * serialised, so controllers can never accidentally leak them.
 */
export const baseSchemaPlugin = (schema: Schema, hiddenFields: string[] = []): void => {
  const hide = ["__v", ...hiddenFields];
  const transform = (_doc: unknown, ret: Record<string, unknown>) => {
    for (const f of hide) delete ret[f];
    return ret;
  };
  schema.set("toJSON", { transform });
  schema.set("toObject", { transform });
};
