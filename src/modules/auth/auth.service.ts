import bcrypt from "bcrypt";
import crypto from "crypto";

import { env } from "@/config/env";
import { TENANT_STATUS, tenantService } from "@/modules/tenants";
import { toUserView, type UserDocument, userService, type UserView } from "@/modules/users";
import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";
import { logger } from "@/shared/infra/logger";
import { mailer } from "@/shared/infra/mailer";
import { permissionsFor } from "@/shared/rbac";

import { type ChangePasswordInput, type LoginInput, type ResetPasswordInput } from "./auth.schemas";
import { tokenService } from "./token.service";

const MAX_FAILED_LOGINS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

export interface Session {
  user: UserView;
  token: string;
}

// Compared against when the email is unknown, so response time does not
// reveal whether an account exists. Generated lazily, once.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= bcrypt.hash(crypto.randomBytes(16).toString("hex"), 12));

const startSession = (user: UserDocument): Session => ({
  user: toUserView(user),
  token: tokenService.sign(String(user._id), user.role),
});

const INVALID_CREDENTIALS = "Invalid email or password.";

/**
 * Authentication policy: credential checks, lockout, sessions and password
 * lifecycle. Identity storage lives in the users module.
 */
export const authService = {
  async login({ email, password }: LoginInput, actor: Actor): Promise<Session> {
    const user = await userService.findForLogin(email);

    const reject = async (reason: string, error = ApiError.unauthenticated(INVALID_CREDENTIALS)) => {
      await eventBus.publish({
        type: "auth.login",
        outcome: "failure",
        reason,
        actor: { ...actor, userId: user ? String(user._id) : undefined },
        tenantId: user?.tenantId ? String(user.tenantId) : undefined,
      });
      return error;
    };

    if (!user) {
      await bcrypt.compare(password, await getDummyHash());
      throw await reject("unknown_email");
    }
    if (user.isActive === false) throw await reject("account_disabled");
    if (user.isLocked()) {
      throw await reject(
        "account_locked",
        new ApiError("ACCOUNT_LOCKED", "Account temporarily locked due to failed logins. Try again later."),
      );
    }

    if (!(await user.comparePassword(password))) {
      const attempts = (user.failedLoginAttempts ?? 0) + 1;
      const lockUntil = attempts >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_DURATION_MS) : undefined;
      await userService.recordLoginFailure(String(user._id), attempts, lockUntil);
      throw await reject("bad_password");
    }

    // An archived workspace closes its users' access entirely.
    if (user.tenantId) {
      const state = await tenantService.getAccessState(String(user.tenantId));
      if (!state || state.status === TENANT_STATUS.ARCHIVED) throw await reject("tenant_unavailable");
    }

    await userService.recordLoginSuccess(String(user._id));
    await eventBus.publish({
      type: "auth.login",
      actor: { ...actor, userId: String(user._id) },
      tenantId: user.tenantId ? String(user.tenantId) : undefined,
    });
    return startSession(user);
  },

  /** Current user, their permissions and (for tenant users) their workspace. */
  async me(userId: string) {
    const user = await userService.findView(userId);
    if (!user) throw ApiError.unauthenticated();
    const tenant = user.tenantId ? await tenantService.getSummary(user.tenantId) : null;
    return { user, permissions: permissionsFor(user.role), tenant };
  },

  async changePassword(userId: string, input: ChangePasswordInput, actor: Actor): Promise<Session> {
    const user = await userService.changePassword(userId, input.currentPassword, input.newPassword);
    await eventBus.publish({ type: "auth.password_changed", actor });
    // Older sessions are now revoked; hand this one a fresh token.
    return startSession(user);
  },

  /** Always resolves without revealing whether the email exists. */
  async requestPasswordReset(email: string, actor: Actor): Promise<void> {
    const reset = await userService.createPasswordReset(email);
    if (!reset) return;
    const userId = String(reset.user._id);
    await eventBus.publish({ type: "auth.password_reset_requested", actor: { ...actor, userId } });

    const resetUrl = `${env.DASHBOARD_URL.replace(/\/$/, "")}/password/reset/${reset.token}`;
    try {
      await mailer.send({
        to: reset.user.email,
        subject: "Portfolio Dashboard – Password Reset",
        text: `Use the link below to reset your password. It expires in 15 minutes.\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
      });
    } catch (err) {
      await userService.cancelPasswordReset(userId);
      logger.error("Failed to send password reset email", { err, userId });
    }
  },

  async resetPassword(token: string, { password }: ResetPasswordInput, actor: Actor): Promise<Session> {
    const user = await userService.completePasswordReset(token, password);
    await eventBus.publish({ type: "auth.password_reset", actor: { ...actor, userId: String(user._id) } });
    return startSession(user);
  },
};
