import bcrypt from "bcrypt";
import crypto from "crypto";
import mongoose, { Schema } from "mongoose";

import { serializationPlugin } from "@/shared/database";
import { ROLE_VALUES, ROLES, TENANT_ROLES } from "@/shared/rbac";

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
