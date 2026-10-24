import mongoose, { Schema, type Types } from "mongoose";

import { serializationPlugin } from "@/shared/database";

import {
  ACTIVITY_TYPES,
  type ActivityType,
  DEMO_STATUS,
  type DemoStatus,
  LEAD_STAGE,
  LEAD_STAGE_VALUES,
  type LeadStage,
} from "./lead.policy";

export interface ILeadActivity {
  _id?: Types.ObjectId;
  type: ActivityType;
  note?: string;
  fromStage?: LeadStage;
  toStage?: LeadStage;
  actorUserId?: Types.ObjectId;
  createdAt: Date;
}

/** A private note by the platform team. Editable and deletable, unlike activities. */
export interface ILeadNote {
  _id?: Types.ObjectId;
  body: string;
  pinned: boolean;
  authorUserId?: Types.ObjectId;
  createdAt: Date;
  /** Set when the body was edited (not when pinned). */
  editedAt?: Date;
}

/**
 * A prospect who asked for the service (platform-scoped: leads exist
 * BEFORE any tenant does). Holds the sales lifecycle and its history.
 */
export interface ILead {
  name: string;
  email: string;
  phone?: string;
  portfolioName: string;
  profession?: string;
  message?: string;
  source: string;
  preferredDemoAt?: Date;
  timezone?: string;
  consentVersion: string;

  stage: LeadStage;
  /** Stage to resume to when leaving on_hold / no_response. */
  stageBeforePause?: LeadStage;
  assigneeUserId?: Types.ObjectId;
  /** @deprecated Single legacy note; converted into `notes[0]` on first read. */
  internalNotes?: string;
  notes: ILeadNote[];
  flags: string[];
  duplicateOfLeadId?: Types.ObjectId;

  contactedAt?: Date;
  demo?: {
    scheduledAt?: Date;
    timezone?: string;
    meetingUrl?: string;
    status?: DemoStatus;
    outcome?: string;
  };
  approval?: { approvedBy?: Types.ObjectId; approvedAt?: Date };
  closedReason?: string;

  /** Emailed on approval; the client accepting it creates the workspace (the only way to complete a lead). */
  invitation?: {
    /** SHA-256 of the emailed token (never selected by default). */
    tokenHash?: string;
    sentAt?: Date;
    expiresAt?: Date;
    acceptedAt?: Date;
  };
  tenantId?: Types.ObjectId;
  provisionedAt?: Date;
  requestId?: string;
  activities: ILeadActivity[];
  // Mongoose timestamps.
  createdAt?: Date;
  updatedAt?: Date;
}

const activitySchema = new Schema<ILeadActivity>(
  {
    type: { type: String, enum: ACTIVITY_TYPES, required: true },
    note: { type: String, maxlength: 2000 },
    fromStage: { type: String, enum: LEAD_STAGE_VALUES },
    toStage: { type: String, enum: LEAD_STAGE_VALUES },
    actorUserId: { type: Schema.Types.ObjectId, ref: "User" },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const noteSchema = new Schema<ILeadNote>(
  {
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    pinned: { type: Boolean, default: false },
    authorUserId: { type: Schema.Types.ObjectId, ref: "User" },
    createdAt: { type: Date, default: Date.now },
    editedAt: Date,
  },
  { _id: true },
);

const leadSchema = new Schema<ILead>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, trim: true, maxlength: 30 },
    portfolioName: { type: String, required: true, trim: true, maxlength: 120 },
    profession: { type: String, trim: true, maxlength: 120 },
    message: { type: String, trim: true, maxlength: 3000 },
    source: { type: String, default: "booking_form", maxlength: 50 },
    preferredDemoAt: Date,
    timezone: { type: String, maxlength: 60 },
    consentVersion: { type: String, required: true, maxlength: 20 },

    stage: { type: String, enum: LEAD_STAGE_VALUES, default: LEAD_STAGE.NEW_REQUEST },
    stageBeforePause: { type: String, enum: LEAD_STAGE_VALUES },
    assigneeUserId: { type: Schema.Types.ObjectId, ref: "User" },
    internalNotes: { type: String, maxlength: 5000 },
    notes: { type: [noteSchema], default: [] },
    flags: { type: [String], default: [] },
    duplicateOfLeadId: { type: Schema.Types.ObjectId, ref: "Lead" },

    contactedAt: Date,
    demo: {
      scheduledAt: Date,
      timezone: { type: String, maxlength: 60 },
      meetingUrl: { type: String, maxlength: 2048 },
      status: { type: String, enum: DEMO_STATUS },
      outcome: { type: String, maxlength: 2000 },
    },
    approval: {
      approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
      approvedAt: Date,
    },
    closedReason: { type: String, maxlength: 1000 },

    invitation: {
      tokenHash: { type: String, select: false },
      sentAt: Date,
      expiresAt: Date,
      acceptedAt: Date,
    },
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant" },
    provisionedAt: Date,
    requestId: { type: String, maxlength: 64 },
    activities: { type: [activitySchema], default: [] },
  },
  { timestamps: true },
);

// Board/table: by stage, newest first. Duplicate detection: by email + recency.
leadSchema.index({ stage: 1, createdAt: -1 });
leadSchema.index({ createdAt: -1 });
leadSchema.index({ email: 1, createdAt: -1 });
leadSchema.index({ "demo.scheduledAt": 1 }, { sparse: true });
leadSchema.index({ "invitation.tokenHash": 1 }, { unique: true, sparse: true });

serializationPlugin(leadSchema);

export const Lead = mongoose.model<ILead>("Lead", leadSchema);
