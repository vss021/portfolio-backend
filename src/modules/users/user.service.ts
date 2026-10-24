import crypto from "crypto";

import { ApiError } from "@/shared/http";
import { type Role } from "@/shared/rbac";

import { User } from "./user.model";
import { type IUser, type UserDocument } from "./user.types";

/** Public, serialisable view of an identity. Never contains secrets. */
export interface UserView {
  _id: string;
  fullName: string;
  email: string;
  role: Role;
  tenantId: string | null;
  lastLoginAt: Date | null;
}

const IDENTITY_FIELDS = "fullName email role tenantId lastLoginAt";

export const toUserView = (
  u: Pick<IUser, "fullName" | "email" | "role" | "tenantId" | "lastLoginAt"> & { _id: unknown },
): UserView => ({
  _id: String(u._id),
  fullName: u.fullName,
  email: u.email,
  role: u.role,
  tenantId: u.tenantId ? String(u.tenantId) : null,
  lastLoginAt: u.lastLoginAt ?? null,
});

const hashToken = (token: string): string => crypto.createHash("sha256").update(token).digest("hex");

/**
 * Identity persistence. Owns every read/write of the User collection; the
 * auth module holds the *policy* (lockout, sessions), this module the data.
 */
export const userService = {
  /** Minimal state checked on every authenticated request. */
  findAuthState(id: string) {
    return User.findById(id).select("role tenantId isActive passwordChangedAt").lean().exec();
  },

  async findView(id: string): Promise<UserView | null> {
    const user = await User.findById(id).select(IDENTITY_FIELDS).lean().exec();
    return user ? toUserView(user) : null;
  },

  /** Hydrated document with the secrets needed to verify a login. */
  findForLogin(email: string): Promise<UserDocument | null> {
    return User.findOne({ email }).select("+password +failedLoginAttempts +lockUntil").exec();
  },

  async recordLoginFailure(id: string, attempts: number, lockUntil?: Date): Promise<void> {
    await User.updateOne(
      { _id: id },
      lockUntil
        ? { $set: { failedLoginAttempts: 0, lockUntil } }
        : { $set: { failedLoginAttempts: attempts } },
    ).exec();
  },

  async recordLoginSuccess(id: string): Promise<void> {
    await User.updateOne(
      { _id: id },
      { $set: { failedLoginAttempts: 0, lastLoginAt: new Date() }, $unset: { lockUntil: 1 } },
    ).exec();
  },

  /** Verifies the current password and sets a new one (revoking older sessions). */
  async changePassword(id: string, currentPassword: string, newPassword: string): Promise<UserDocument> {
    const doc = await User.findById(id).select("+password").exec();
    if (!doc) throw ApiError.unauthenticated();
    if (!(await doc.comparePassword(currentPassword))) {
      throw ApiError.validation("Current password is incorrect.");
    }
    doc.password = newPassword;
    await doc.save();
    return doc;
  },

  /** Returns the plaintext reset token (to email) or null for unknown/disabled accounts. */
  async createPasswordReset(email: string): Promise<{ user: UserDocument; token: string } | null> {
    const user = await User.findOne({ email, isActive: { $ne: false } }).exec();
    if (!user) return null;
    const token = user.createPasswordResetToken();
    await user.save({ validateBeforeSave: false });
    return { user, token };
  },

  async cancelPasswordReset(id: string): Promise<void> {
    await User.updateOne({ _id: id }, { $unset: { resetPasswordToken: 1, resetPasswordExpire: 1 } }).exec();
  },

  async completePasswordReset(token: string, newPassword: string): Promise<UserDocument> {
    const user = await User.findOne({
      resetPasswordToken: hashToken(token),
      resetPasswordExpire: { $gt: new Date() },
    }).exec();
    if (!user) throw ApiError.validation("Reset token is invalid or has expired.");

    user.password = newPassword;
    user.set({
      resetPasswordToken: undefined,
      resetPasswordExpire: undefined,
      failedLoginAttempts: 0,
      lockUntil: undefined,
    });
    await user.save();
    return user;
  },

  async updateIdentity(
    id: string,
    changes: { email?: string | undefined; fullName?: string | undefined },
  ): Promise<void> {
    const $set = {
      ...(changes.email && { email: changes.email }),
      ...(changes.fullName && { fullName: changes.fullName }),
    };
    if (Object.keys($set).length) await User.updateOne({ _id: id }, { $set }, { runValidators: true }).exec();
  },

  async create(
    data: Pick<IUser, "fullName" | "email" | "password" | "role"> & Partial<Pick<IUser, "tenantId">>,
  ) {
    return toUserView(await User.create(data));
  },

  /** Ops: change a role (and tenant membership). Validators enforce the tenant/role invariant. */
  async setRole(email: string, role: Role, tenantId?: string): Promise<boolean> {
    const update = tenantId ? { $set: { role, tenantId } } : { $set: { role }, $unset: { tenantId: 1 } };
    const res = await User.updateOne({ email }, update, { runValidators: true }).exec();
    return res.matchedCount > 0;
  },

  /** Compensation for a failed provisioning only. */
  async removeById(id: string): Promise<void> {
    await User.deleteOne({ _id: id }).exec();
  },

  exists(filter: { email?: string; role?: Role }): Promise<boolean> {
    return User.exists(filter)
      .exec()
      .then((r) => r !== null);
  },
};
