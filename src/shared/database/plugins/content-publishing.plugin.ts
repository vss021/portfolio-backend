import { type Schema } from "mongoose";

/** Publishing state shared by all portfolio content. */
export const CONTENT_STATUS = { DRAFT: "draft", PUBLISHED: "published" } as const;
export type ContentStatus = (typeof CONTENT_STATUS)[keyof typeof CONTENT_STATUS];
export const CONTENT_STATUS_VALUES = Object.values(CONTENT_STATUS) as [ContentStatus, ...ContentStatus[]];

export interface ContentPublishing {
  status: ContentStatus;
  sortOrder: number;
  publishedAt?: Date;
}

/**
 * Adds publishing fields + the two index shapes every content list uses.
 * Public endpoints filter `status: "published"`; `sortOrder` drives manual ordering.
 */
export const contentPublishingPlugin = (schema: Schema): void => {
  schema.add({
    status: { type: String, enum: CONTENT_STATUS_VALUES, default: CONTENT_STATUS.DRAFT },
    sortOrder: { type: Number, default: 0 },
    publishedAt: { type: Date },
  });
  schema.index({ tenantId: 1, status: 1, sortOrder: 1, createdAt: -1 }); // public listing
  schema.index({ tenantId: 1, createdAt: -1 }); // dashboard listing
};
