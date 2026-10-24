import { type HydratedDocument, type Model, type Types } from "mongoose";

import { type Role } from "@/shared/rbac";

import { type PanelPreferences } from "./user.preferences";

/**
 * Platform identity only. Portfolio content (about, avatar, resume, socials)
 * lives in the tenant-owned `PortfolioProfile`.
 */
export interface IUser {
  fullName: string;
  email: string;
  password: string;
  role: Role;
  /** Required for client_admin, absent for super_admin. */
  tenantId?: Types.ObjectId;
  isActive: boolean;
  // Personal profile (self-service, shown in the dashboard only).
  phone?: string;
  jobTitle?: string;
  bio?: string;
  /** IANA zone, e.g. "Asia/Kolkata". Dashboard dates display in it. */
  timezone?: string;
  preferences?: Partial<PanelPreferences>;
  // Security bookkeeping – never serialised.
  passwordChangedAt?: Date;
  resetPasswordToken?: string;
  resetPasswordExpire?: Date;
  failedLoginAttempts: number;
  lockUntil?: Date;
  lastLoginAt?: Date;
  createdAt?: Date;
}

export interface IUserMethods {
  comparePassword(candidate: string): Promise<boolean>;
  createPasswordResetToken(): string;
  isLocked(): boolean;
}

export type UserDocument = HydratedDocument<IUser, IUserMethods>;
export type UserModel = Model<IUser, object, IUserMethods>;
