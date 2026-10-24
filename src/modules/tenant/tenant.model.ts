import mongoose, { Schema, Types } from "mongoose";
import { TENANT_STATUS, TENANT_STATUS_VALUES, TenantStatus } from "../../constants/lifecycle";
import { baseSchemaPlugin } from "../../core/schemaPlugins";

export const ONBOARDING_STATUS = ["pending", "in_progress", "completed"] as const;

export interface ITenant {
  name: string;
  slug: string;
  status: TenantStatus;
  /** Platform-controlled switch for public portfolio visibility (decision D4). */
  publicAccessEnabled: boolean;
  primaryAdminUserId?: Types.ObjectId;
  onboardingStatus: (typeof ONBOARDING_STATUS)[number];
  approvedLeadId?: Types.ObjectId;
  planId?: string;
  activatedAt?: Date;
  suspendedAt?: Date;
  suspensionReason?: string;
  offboardedAt?: Date;
  settings: {
    contactFormEnabled: boolean;
  };
}

const tenantSchema = new Schema<ITenant>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/,
    },
    status: { type: String, enum: TENANT_STATUS_VALUES, default: TENANT_STATUS.PROVISIONING, index: true },
    publicAccessEnabled: { type: Boolean, default: true },
    primaryAdminUserId: { type: Schema.Types.ObjectId, ref: "User" },
    onboardingStatus: { type: String, enum: ONBOARDING_STATUS, default: "pending" },
    // Unique: one tenant per approved lead – prevents duplicate provisioning (FR-015).
    approvedLeadId: { type: Schema.Types.ObjectId, ref: "Lead", unique: true, sparse: true },
    planId: { type: String },
    activatedAt: Date,
    suspendedAt: Date,
    suspensionReason: { type: String, maxlength: 500 },
    offboardedAt: Date,
    settings: {
      contactFormEnabled: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

baseSchemaPlugin(tenantSchema);

export const Tenant = mongoose.model<ITenant>("Tenant", tenantSchema);
