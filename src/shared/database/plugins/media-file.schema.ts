import { Schema } from "mongoose";

import { type MediaFile } from "@/shared/infra/media-storage";

/** Embedded reference to a stored asset. */
export const mediaFileSchema = new Schema<MediaFile>(
  {
    public_id: { type: String, required: true },
    url: { type: String, required: true },
  },
  { _id: false },
);
