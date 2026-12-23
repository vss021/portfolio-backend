import { type Request, type Response } from "express";
import { z } from "zod";

import { type authSchemas, authService, sessionCookie, sessionMetaOf } from "@/modules/auth";
import { profileFilesOf, profileService, updateProfileSchema } from "@/modules/portfolio";
import { userService } from "@/modules/users";
import { actorOf, ApiError, asyncHandler, respond } from "@/shared/http";
import { email } from "@/shared/validation";

/**
 * The old dashboard's profile form sends login email + profile fields together.
 * Changing the email requires `currentPassword`, exactly like /account/profile.
 */
export const legacyProfileUpdateSchema = updateProfileSchema.extend({
  email: email.optional(),
  currentPassword: z.string().max(128).optional(),
});
type LegacyProfileUpdate = z.infer<typeof legacyProfileUpdateSchema>;

/**
 * The pre-tenancy "user" object: identity merged with the tenant's portfolio
 * profile, because the old dashboard reads both from `user`.
 */
const accountView = async (userId: string) => {
  const user = await userService.findView(userId);
  if (!user) throw ApiError.unauthenticated();
  if (!user.tenantId) return user;

  const profile = await profileService.get({ tenantId: user.tenantId, source: "session" }).catch(() => null);
  if (!profile) return user;
  const { _id: _profileId, ...profileFields } = profile;
  return { ...profileFields, ...user };
};

export const legacyAccountController = {
  login: asyncHandler(async (req: Request<object, unknown, authSchemas.LoginInput>, res: Response) => {
    const { user, token } = await authService.login(req.body, actorOf(req), sessionMetaOf(req));
    sessionCookie.set(res, token);
    respond(res, 200, { message: "Login successful!", data: await accountView(user._id) });
  }),

  me: asyncHandler(async (req: Request, res: Response) => {
    respond(res, 200, { data: await accountView(req.user!.id) });
  }),

  resetPassword: asyncHandler(
    async (req: Request<{ token: string }, unknown, authSchemas.ResetPasswordInput>, res: Response) => {
      const { user, token } = await authService.resetPassword(
        req.params.token,
        req.body,
        actorOf(req),
        sessionMetaOf(req),
      );
      sessionCookie.set(res, token);
      respond(res, 200, { message: "Password reset successfully!", data: await accountView(user._id) });
    },
  ),

  /** Requires `requireTenantAccess("write")` upstream. */
  updateProfile: asyncHandler(async (req: Request<object, unknown, LegacyProfileUpdate>, res: Response) => {
    const { email: newEmail, currentPassword, ...profile } = req.body;
    const userId = req.user!.id;
    // Re-checks the password (400 without it), and is a no-op when the email is unchanged.
    if (newEmail) await userService.changeEmail(userId, newEmail, currentPassword);
    await userService.updateIdentity(userId, { fullName: profile.fullName });
    await profileService.update(req.tenantContext!, profile, profileFilesOf(req), actorOf(req));
    respond(res, 200, { message: "Profile updated!", data: await accountView(userId) });
  }),
};
