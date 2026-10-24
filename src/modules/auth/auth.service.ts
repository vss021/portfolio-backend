import crypto from "crypto";
import bcrypt from "bcrypt";
import { env } from "../../config/env";
import { permissionsFor } from "../../constants/roles";
import { Actor } from "../../core/contentService";
import { mailService } from "../../services/mail.service";
import { tokenService } from "../../services/token.service";
import { ApiError } from "../../utils/ApiError";
import { logger } from "../../utils/logger";
import { auditService } from "../audit/audit.service";
import { PortfolioProfile } from "../portfolioProfile/portfolioProfile.model";
import { Tenant } from "../tenant/tenant.model";
import { User } from "../user/user.model";
import { UserDocument } from "../user/user.types";
import { LoginInput, ResetPasswordInput, UpdatePasswordInput } from "./auth.validation";

const MAX_FAILED_LOGINS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

// Compared against when the email is unknown so response time does not reveal
// whether an account exists. Generated lazily, once.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= bcrypt.hash(crypto.randomBytes(16).toString("hex"), 12));

/** Explicit output allowlist – never serialise raw user documents. */
export const serializeUser = (u: {
  _id: unknown;
  fullName: string;
  email: string;
  role: string;
  tenantId?: unknown;
  lastLoginAt?: Date | undefined;
}) => ({
  _id: String(u._id),
  fullName: u.fullName,
  email: u.email,
  role: u.role,
  tenantId: u.tenantId ? String(u.tenantId) : null,
  lastLoginAt: u.lastLoginAt ?? null,
});

const issueSession = (doc: UserDocument) => ({
  user: serializeUser(doc),
  token: tokenService.sign(String(doc._id), doc.role),
});

export const authService = {
  async login({ email, password }: LoginInput, requestId?: string) {
    const doc = await User.findOne({ email }).select("+password +failedLoginAttempts +lockUntil").exec();
    const fail = async (reason: string) => {
      await auditService.record({
        action: "auth.login",
        outcome: "failure",
        actorUserId: doc ? String(doc._id) : undefined,
        tenantId: doc?.tenantId ? String(doc.tenantId) : undefined,
        requestId,
        reason,
      });
      return ApiError.unauthorized("Invalid email or password.");
    };

    if (!doc) {
      await bcrypt.compare(password, await getDummyHash());
      throw await fail("unknown_email");
    }
    if (doc.isActive === false) throw await fail("account_disabled");
    if (doc.isLocked()) {
      await fail("account_locked");
      throw new ApiError("Account temporarily locked due to failed logins. Try again later.", 423);
    }

    if (!(await doc.comparePassword(password))) {
      const attempts = (doc.failedLoginAttempts ?? 0) + 1;
      await User.updateOne(
        { _id: doc._id },
        attempts >= MAX_FAILED_LOGINS
          ? { $set: { failedLoginAttempts: 0, lockUntil: new Date(Date.now() + LOCK_DURATION_MS) } }
          : { $set: { failedLoginAttempts: attempts } }
      ).exec();
      throw await fail("bad_password");
    }

    // Tenant status gates login for tenant users (archived = no access).
    if (doc.tenantId) {
      const tenant = await Tenant.findById(doc.tenantId).select("status").lean().exec();
      if (!tenant || tenant.status === "archived") throw await fail("tenant_unavailable");
    }

    await User.updateOne(
      { _id: doc._id },
      { $set: { failedLoginAttempts: 0, lastLoginAt: new Date() }, $unset: { lockUntil: 1 } }
    ).exec();
    await auditService.record({
      action: "auth.login",
      actorUserId: String(doc._id),
      tenantId: doc.tenantId ? String(doc.tenantId) : undefined,
      requestId,
    });
    return issueSession(doc);
  },

  /** Current user, their permissions and (for tenant users) their workspace. */
  async me(userId: string) {
    const user = await User.findById(userId).select("fullName email role tenantId lastLoginAt").lean().exec();
    if (!user) throw ApiError.unauthorized();
    const tenant = user.tenantId
      ? await Tenant.findById(user.tenantId).select("name slug status publicAccessEnabled onboardingStatus").lean().exec()
      : null;
    return { user: serializeUser(user), permissions: permissionsFor(user.role), tenant };
  },

  /**
   * Legacy `/user/me` shape: identity merged with the tenant's portfolio
   * profile, as the pre-tenancy dashboard expects. Removed in Phase 4.
   */
  async legacyMe(userId: string) {
    const user = await User.findById(userId).select("fullName email role tenantId lastLoginAt").lean().exec();
    if (!user) throw ApiError.unauthorized();
    const profile = user.tenantId
      ? await PortfolioProfile.findOne({ tenantId: user.tenantId }).select("-__v -tenantId -_id").lean().exec()
      : null;
    return { ...(profile ?? {}), ...serializeUser(user) };
  },

  async updatePassword(userId: string, { currentPassword, newPassword }: UpdatePasswordInput, actor: Actor) {
    const doc = await User.findById(userId).select("+password").exec();
    if (!doc) throw ApiError.unauthorized();
    if (!(await doc.comparePassword(currentPassword))) {
      throw ApiError.badRequest("Current password is incorrect.");
    }
    doc.password = newPassword;
    await doc.save();
    await auditService.record({ action: "auth.password_changed", actorUserId: userId, requestId: actor.requestId });
    // Older sessions are now revoked; hand this one a fresh token.
    return issueSession(doc);
  },

  /** Always resolves with no hint whether the email exists. */
  async forgotPassword(email: string, requestId?: string): Promise<void> {
    const doc = await User.findOne({ email, isActive: { $ne: false } }).exec();
    if (!doc) return;

    const token = doc.createPasswordResetToken();
    await doc.save({ validateBeforeSave: false });
    await auditService.record({ action: "auth.password_reset_requested", actorUserId: String(doc._id), requestId });

    const resetUrl = `${env.DASHBOARD_URL.replace(/\/$/, "")}/password/reset/${token}`;
    try {
      await mailService.send({
        to: doc.email,
        subject: "Portfolio Dashboard – Password Reset",
        text: `Use the link below to reset your password. It expires in 15 minutes.\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
      });
    } catch (err) {
      await User.updateOne({ _id: doc._id }, { $unset: { resetPasswordToken: 1, resetPasswordExpire: 1 } }).exec();
      logger.error("Failed to send password reset email", { err, userId: String(doc._id) });
    }
  },

  async resetPassword(token: string, { password }: ResetPasswordInput, requestId?: string) {
    const hashed = crypto.createHash("sha256").update(token).digest("hex");
    const doc = await User.findOne({
      resetPasswordToken: hashed,
      resetPasswordExpire: { $gt: new Date() },
    }).exec();
    if (!doc) throw ApiError.badRequest("Reset token is invalid or has expired.");

    doc.password = password;
    doc.set({ resetPasswordToken: undefined, resetPasswordExpire: undefined, failedLoginAttempts: 0, lockUntil: undefined });
    await doc.save();
    await auditService.record({ action: "auth.password_reset", actorUserId: String(doc._id), requestId });
    return issueSession(doc);
  },
};
