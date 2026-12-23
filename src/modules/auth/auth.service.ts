import bcrypt from "bcrypt";
import crypto from "crypto";

import { env } from "@/config/env";
import { mailService, passwordReset } from "@/mail";
import { TENANT_STATUS, tenantService } from "@/modules/tenants";
import { toUserView, type UserDocument, userService, type UserView } from "@/modules/users";
import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";
import { logger } from "@/shared/infra/logger";
import { permissionsFor } from "@/shared/rbac";

import { type ChangePasswordInput, type LoginInput, type ResetPasswordInput } from "./auth.schemas";
import { type SessionMeta, sessionService } from "./session.service";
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

/** Issues a JWT bound to a new server-side session record. */
const startSession = async (user: UserDocument, meta: SessionMeta = {}): Promise<Session> => {
  const jti = sessionService.newJti();
  const token = tokenService.sign(String(user._id), user.role, jti);
  await sessionService.create(String(user._id), jti, tokenService.expiresAt(token), meta);
  return { user: toUserView(user), token };
};

const INVALID_CREDENTIALS = "Invalid email or password.";

/** Tenant users' auth events carry their tenant so the workspace activity log can show them. */
const tenantIdOf = (
  user: { tenantId?: { toString(): string } | null } | null | undefined,
): string | undefined => (user?.tenantId ? user.tenantId.toString() : undefined);

const tenantIdOfUser = async (userId: string): Promise<string | undefined> =>
  tenantIdOf(await userService.findAuthState(userId));

/**
 * Authentication policy: credential checks, lockout, sessions and password
 * lifecycle. Identity storage lives in the users module.
 */
export const authService = {
  async login({ email, password }: LoginInput, actor: Actor, meta: SessionMeta = {}): Promise<Session> {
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
    return startSession(user, meta);
  },

  /** Revokes the session behind a cookie/bearer token, if it is genuine. Never throws. */
  async logout(token: string | undefined, actor: Actor): Promise<void> {
    if (!token) return;
    const payload = tokenService.verifyIgnoringExpiry(token);
    if (!payload?.jti) return;
    if (await sessionService.revoke(payload.jti)) {
      const tenantId = await tenantIdOfUser(payload.sub);
      await eventBus.publish({ type: "auth.logout", actor: { ...actor, userId: payload.sub }, tenantId });
    }
  },

  /** "Sign out of all devices": revokes every session of the user, including the current one. */
  async logoutAll(userId: string, actor: Actor): Promise<number> {
    const revoked = await sessionService.revokeAll(userId);
    await eventBus.publish({
      type: "auth.logout_all",
      actor: { ...actor, userId },
      tenantId: await tenantIdOfUser(userId),
      metadata: { revoked },
    });
    return revoked;
  },

  /** Current user, their permissions and (for tenant users) their workspace. */
  async me(userId: string) {
    const user = await userService.findView(userId);
    if (!user) throw ApiError.unauthenticated();
    const tenant = user.tenantId ? await tenantService.getSummary(user.tenantId) : null;
    return { user, permissions: permissionsFor(user.role), tenant };
  },

  /** Every other session is revoked; the caller continues on a fresh session. */
  async changePassword(
    userId: string,
    input: ChangePasswordInput,
    actor: Actor,
    meta: SessionMeta = {},
  ): Promise<Session> {
    const user = await userService.changePassword(userId, input.currentPassword, input.newPassword);
    await sessionService.revokeAll(userId);
    await eventBus.publish({ type: "auth.password_changed", actor, tenantId: tenantIdOf(user) });
    return startSession(user, meta);
  },

  /**
   * Always resolves without revealing whether the email exists. Mail delivery
   * happens after the response (not awaited), so response time does not
   * depend on whether an account was found.
   */
  async requestPasswordReset(email: string, actor: Actor): Promise<void> {
    const reset = await userService.createPasswordReset(email);
    if (!reset) return;
    const userId = String(reset.user._id);
    await eventBus.publish({
      type: "auth.password_reset_requested",
      actor: { ...actor, userId },
      tenantId: tenantIdOf(reset.user),
    });

    const resetUrl = `${env.DASHBOARD_URL.replace(/\/$/, "")}/password/reset/${reset.token}`;
    void mailService
      .send(passwordReset, reset.user.email, {
        name: reset.user.fullName,
        resetUrl,
        expiresInMinutes: 15,
      })
      // A link nobody received must not stay valid.
      .then(({ sent }) => (sent ? undefined : userService.cancelPasswordReset(userId)))
      .catch((err: unknown) => logger.error("Password reset delivery failed", { err, userId }));
  },

  async resetPassword(
    token: string,
    { password }: ResetPasswordInput,
    actor: Actor,
    meta: SessionMeta = {},
  ): Promise<Session> {
    const user = await userService.completePasswordReset(token, password);
    await sessionService.revokeAll(String(user._id));
    await eventBus.publish({
      type: "auth.password_reset",
      actor: { ...actor, userId: String(user._id) },
      tenantId: tenantIdOf(user),
    });
    return startSession(user, meta);
  },
};
