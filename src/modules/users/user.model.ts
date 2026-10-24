import bcrypt from "bcrypt";
import crypto from "crypto";
import mongoose, { Schema } from "mongoose";

import { serializationPlugin } from "@/shared/database";
import { ROLE_VALUES, ROLES, TENANT_ROLES } from "@/shared/rbac";

import {
  DEFAULT_PREFERENCES as D,
  PANEL_ACCENTS,
  PANEL_DENSITIES,
  PANEL_FONT_SIZES,
  PANEL_HOUR_CYCLES,
  PANEL_RADII,
  PANEL_SIDEBARS,
  PANEL_THEMES,
  type PanelPreferences,
} from "./user.preferences";
import { type IUser, type IUserMethods, type UserModel } from "./user.types";

const BCRYPT_ROUNDS = 12;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

export const SENSITIVE_USER_FIELDS = [
  "password",
  "resetPasswordToken",
  "resetPasswordExpire",
  "failedLoginAttempts",
  "lockUntil",
  "passwordChangedAt",
];

const preferencesSchema = new Schema<PanelPreferences>(
  {
    theme: { type: String, enum: PANEL_THEMES, default: D.theme },
    accent: { type: String, enum: PANEL_ACCENTS, default: D.accent },
    density: { type: String, enum: PANEL_DENSITIES, default: D.density },
    radius: { type: String, enum: PANEL_RADII, default: D.radius },
    fontSize: { type: String, enum: PANEL_FONT_SIZES, default: D.fontSize },
    sidebar: { type: String, enum: PANEL_SIDEBARS, default: D.sidebar },
    hourCycle: { type: String, enum: PANEL_HOUR_CYCLES, default: D.hourCycle },
    landingPage: { type: String, maxlength: 100, default: D.landingPage },
    reduceMotion: { type: Boolean, default: D.reduceMotion },
  },
  { _id: false },
);

// Global login identity: email is globally unique (PRD §5.6).
const userSchema = new Schema<IUser, UserModel, IUserMethods>(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 8, select: false },
    role: { type: String, enum: ROLE_VALUES, required: true, default: ROLES.CLIENT_ADMIN },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      index: true,
      validate: {
        validator(this: IUser, v: unknown) {
          // Tenant roles must belong to a tenant; platform roles must not.
          return TENANT_ROLES.includes(this.role) ? !!v : !v;
        },
        message: "tenantId is required for tenant roles and forbidden for platform roles.",
      },
    },
    isActive: { type: Boolean, default: true },
    phone: { type: String, trim: true, maxlength: 30 },
    jobTitle: { type: String, trim: true, maxlength: 100 },
    bio: { type: String, trim: true, maxlength: 500 },
    timezone: { type: String, trim: true, maxlength: 64 },
    preferences: { type: preferencesSchema },
    passwordChangedAt: { type: Date, select: false },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpire: { type: Date, select: false },
    failedLoginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },
    lastLoginAt: { type: Date },
  },
  { timestamps: true },
);

userSchema.index({ resetPasswordToken: 1 }, { sparse: true });

serializationPlugin(userSchema, SENSITIVE_USER_FIELDS);

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, BCRYPT_ROUNDS);
  if (!this.isNew) {
    // -1s: the JWT issued right after this save must still be valid.
    this.passwordChangedAt = new Date(Date.now() - 1000);
  }
});

userSchema.methods.comparePassword = function (candidate: string): Promise<boolean> {
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.createPasswordResetToken = function (): string {
  const token = crypto.randomBytes(32).toString("hex");
  this.resetPasswordToken = crypto.createHash("sha256").update(token).digest("hex");
  this.resetPasswordExpire = new Date(Date.now() + RESET_TOKEN_TTL_MS);
  return token;
};

userSchema.methods.isLocked = function (): boolean {
  return Boolean(this.lockUntil && this.lockUntil.getTime() > Date.now());
};

export const User = mongoose.model<IUser, UserModel>("User", userSchema);
