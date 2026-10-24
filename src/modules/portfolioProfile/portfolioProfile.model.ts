import mongoose, { Schema, Types } from "mongoose";
import { baseSchemaPlugin, IMediaFile, mediaFileSchema } from "../../core/schemaPlugins";
import { tenantScopedPlugin } from "../../core/tenancy";

export interface IPortfolioProfile {
  tenantId: Types.ObjectId;
  fullName: string;
  headline?: string;
  aboutMe?: string;
  /** Contact details are private (dashboard only) unless explicitly made public. */
  contactEmail?: string;
  phone?: string;
  showContactDetails: boolean;
  avatar?: IMediaFile;
  resume?: IMediaFile;
  portfolioURL?: string;
  githubURL?: string;
  instagramURL?: string;
  twitterURL?: string;
  linkedInURL?: string;
  facebookURL?: string;
  seo: { title?: string; description?: string };
}

const portfolioProfileSchema = new Schema<IPortfolioProfile>(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    headline: { type: String, trim: true, maxlength: 200 },
    aboutMe: { type: String, trim: true, maxlength: 5000 },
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
  { timestamps: true }
);

portfolioProfileSchema.plugin(tenantScopedPlugin);
// Exactly one profile per tenant.
portfolioProfileSchema.index({ tenantId: 1 }, { unique: true });

baseSchemaPlugin(portfolioProfileSchema);

export const PortfolioProfile = mongoose.model<IPortfolioProfile>("PortfolioProfile", portfolioProfileSchema);
