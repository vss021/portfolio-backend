import crypto from "crypto";

import { ApiError } from "@/shared/http";
import { type Role, TENANT_ROLES } from "@/shared/rbac";

import { User } from "./user.model";
import { type PanelPreferences, resolvePreferences } from "./user.preferences";
import { type IUser, type UserDocument } from "./user.types";

/** Public, serialisable view of an identity. Never contains secrets. */
export interface UserView {
  _id: string;
  fullName: string;
  email: string;
  role: Role;
  tenantId: string | null;
  lastLoginAt: Date | null;
  phone: string | null;
  jobTitle: string | null;
  bio: string | null;
  timezone: string | null;
  createdAt: Date | null;
  preferences: PanelPreferences;
}

export type ProfileChanges = Partial<Record<"fullName" | "phone" | "jobTitle" | "bio" | "timezone", string>>;

const IDENTITY_FIELDS =
  "fullName email role tenantId lastLoginAt phone jobTitle bio timezone createdAt preferences";

type ViewSource = Pick<IUser, "fullName" | "email" | "role"> &
  Partial<
    Pick<
      IUser,
      "tenantId" | "lastLoginAt" | "phone" | "jobTitle" | "bio" | "timezone" | "createdAt" | "preferences"
    >
  > & { _id: unknown };

export const toUserView = (u: ViewSource): UserView => ({
  _id: String(u._id),
  fullName: u.fullName,
  email: u.email,
  role: u.role,
  tenantId: u.tenantId ? String(u.tenantId) : null,
  lastLoginAt: u.lastLoginAt ?? null,
  phone: u.phone || null,
  jobTitle: u.jobTitle || null,
  bio: u.bio || null,
  timezone: u.timezone || null,
  createdAt: u.createdAt ?? null,
  preferences: resolvePreferences(u.preferences),
});

/** `""` clears a field; `undefined` leaves it untouched. */
const toSetUnset = (changes: Record<string, string | undefined>) => {
  const $set: Record<string, string> = {};
  const $unset: Record<string, 1> = {};
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (value === "") $unset[key] = 1;
    else $set[key] = value;
  }
  return { ...(Object.keys($set).length && { $set }), ...(Object.keys($unset).length && { $unset }) };
};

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

  /** Self-service personal details. Returns the updated view. */
  async updateProfile(id: string, changes: ProfileChanges): Promise<UserView> {
    const update = toSetUnset(changes);
    const user = await User.findByIdAndUpdate(id, update, { new: true, runValidators: true })
      .select(IDENTITY_FIELDS)
      .lean()
      .exec();
    if (!user) throw ApiError.unauthenticated();
    return toUserView(user);
  },

  /** Changes the sign-in email after re-checking the password. A taken email surfaces as 409. */
  async changeEmail(id: string, email: string, currentPassword: string | undefined): Promise<void> {
    const doc = await User.findById(id).select("+password email").exec();
    if (!doc) throw ApiError.unauthenticated();
    if (doc.email === email) return;
    if (!currentPassword || !(await doc.comparePassword(currentPassword))) {
      const message = currentPassword
        ? "Current password is incorrect."
        : "Enter your current password to change your email.";
      throw ApiError.validation(message, [{ field: "currentPassword", message }]);
    }
    if (await User.exists({ email, _id: { $ne: id } })) {
      throw ApiError.conflict("Another account already uses this email.");
    }
    doc.email = email;
    await doc.save();
  },

  /** Merges the given preference keys; others keep their stored (or default) value. */
  async updatePreferences(id: string, changes: Partial<PanelPreferences>): Promise<PanelPreferences> {
    const $set = Object.fromEntries(
      Object.entries(changes)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [`preferences.${k}`, v as unknown]),
    );
    const user = await User.findByIdAndUpdate(id, { $set }, { new: true, runValidators: true })
      .select("preferences")
      .lean()
      .exec();
    if (!user) throw ApiError.unauthenticated();
    return resolvePreferences(user.preferences);
  },

  async resetPreferences(id: string): Promise<PanelPreferences> {
    await User.updateOne({ _id: id }, { $unset: { preferences: 1 } }).exec();
    return resolvePreferences();
  },

  async create(
    data: Pick<IUser, "fullName" | "email" | "password" | "role"> & Partial<Pick<IUser, "tenantId">>,
  ) {
    return toUserView(await User.create(data));
  },

  /** Ops: change a role (and tenant membership). Validators enforce the tenant/role invariant. */
  async setRole(email: string, role: Role, tenantId?: string): Promise<boolean> {
    // `$unset` skips custom validators, so the "tenant role needs a tenant" half is checked here.
    if (TENANT_ROLES.includes(role) && !tenantId) {
      throw ApiError.validation(`Role "${role}" requires a tenant.`);
    }
    const update = tenantId ? { $set: { role, tenantId } } : { $set: { role }, $unset: { tenantId: 1 } };
    const res = await User.updateOne({ email }, update, { runValidators: true }).exec();
    return res.matchedCount > 0;
  },

  /** Compensation for a failed provisioning only. */
  async removeById(id: string): Promise<void> {
    await User.deleteOne({ _id: id }).exec();
  },

  /** Display names for showing who did what (missing ids are simply absent). */
  async namesByIds(ids: string[]): Promise<Record<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return {};
    const users = await User.find({ _id: { $in: unique } })
      .select("fullName")
      .lean()
      .exec();
    return Object.fromEntries(users.map((u) => [String(u._id), u.fullName]));
  },

  exists(filter: { email?: string; role?: Role }): Promise<boolean> {
    return User.exists(filter)
      .exec()
      .then((r) => r !== null);
  },
};
