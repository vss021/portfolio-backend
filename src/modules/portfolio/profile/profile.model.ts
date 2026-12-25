import mongoose, { Schema, type Types } from "mongoose";

import { mediaFileSchema, serializationPlugin } from "@/shared/database";
import { type MediaFile } from "@/shared/infra/media-storage";
import { tenantScopedPlugin } from "@/shared/tenancy";

/** The tenant's public-facing portfolio identity (one per tenant). */
export interface IPortfolioProfile {
  tenantId: Types.ObjectId;
  fullName: string;
  headline?: string;
  /** Separate titles, typed one at a time under the name on the portfolio. */
  titles?: string[];
  aboutMe?: string;
  /** What the owner offers clients ("What I can help with"); in display order. */
  services?: { title: string; description?: string }[];
  /** Contact details are private (dashboard only) unless explicitly made public. */
  contactEmail?: string;
  phone?: string;
  showContactDetails: boolean;
  avatar?: MediaFile;
  resume?: MediaFile;
  portfolioURL?: string;
  githubURL?: string;
  instagramURL?: string;
  twitterURL?: string;
  linkedInURL?: string;
  facebookURL?: string;
  seo: { title?: string; description?: string };
}

const profileSchema = new Schema<IPortfolioProfile>(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    headline: { type: String, trim: true, maxlength: 200 },
    titles: { type: [{ type: String, trim: true, maxlength: 60 }], default: undefined },
    aboutMe: { type: String, trim: true, maxlength: 5000 },
    services: {
      type: [
        {
          _id: false,
          title: { type: String, required: true, trim: true, maxlength: 60 },
          description: { type: String, trim: true, maxlength: 240 },
        },
      ],
      default: undefined,
    },
    contactEmail: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    showContactDetails: { type: Boolean, default: false },
    avatar: { type: mediaFileSchema },
    resume: { type: mediaFileSchema },
    portfolioURL: { type: String, trim: true },
    githubURL: { type: String, trim: true },
    instagramURL: { type: String, trim: true },
    twitterURL: { type: String, trim: true },
    linkedInURL: { type: String, trim: true },
    facebookURL: { type: String, trim: true },
    seo: {
      title: { type: String, trim: true, maxlength: 70 },
      description: { type: String, trim: true, maxlength: 160 },
    },
  },
  { timestamps: true },
);

profileSchema.plugin(tenantScopedPlugin);
profileSchema.index({ tenantId: 1 }, { unique: true }); // exactly one profile per tenant
serializationPlugin(profileSchema);

export const PortfolioProfile = mongoose.model<IPortfolioProfile>("PortfolioProfile", profileSchema);
