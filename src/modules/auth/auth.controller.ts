import { Request, Response } from "express";
import { actorOf } from "../../core/contentController";
import { tokenService } from "../../services/token.service";
import { respond } from "../../utils/ApiResponse";
import { catchAsync } from "../../utils/catchAsync";
import { portfolioProfileService } from "../portfolioProfile/portfolioProfile.service";
import { profileFiles } from "../portfolioProfile/portfolioProfile.controller";
import { LegacyUpdateProfileInput } from "../portfolioProfile/portfolioProfile.validation";
import { User } from "../user/user.model";
import { authService } from "./auth.service";
import { LoginInput, ResetPasswordInput, UpdatePasswordInput } from "./auth.validation";

/** Legacy responses carry the merged user+profile object the old dashboard reads. */
const sessionUser = async (res: Response, userId: string, fallback: unknown) =>
  res.locals.legacy ? authService.legacyMe(userId) : fallback;

export const authController = {
  login: catchAsync(async (req: Request<object, unknown, LoginInput>, res: Response) => {
    const { user, token } = await authService.login(req.body, req.id);
    tokenService.setAuthCookie(res, token);
    respond(res, 200, {
      message: "Login successful!",
      data: await sessionUser(res, user._id, user),
      legacyKey: "user",
    });
  }),

  logout: catchAsync(async (_req: Request, res: Response) => {
    tokenService.clearAuthCookie(res);
    respond(res, 200, { message: "Logged out successfully." });
  }),

  me: catchAsync(async (req: Request, res: Response) => {
    if (res.locals.legacy) {
      respond(res, 200, { data: await authService.legacyMe(req.user!.id), legacyKey: "user" });
      return;
    }
    respond(res, 200, { data: await authService.me(req.user!.id) });
  }),

  updatePassword: catchAsync(async (req: Request<object, unknown, UpdatePasswordInput>, res: Response) => {
    const { token } = await authService.updatePassword(req.user!.id, req.body, actorOf(req));
    tokenService.setAuthCookie(res, token);
    respond(res, 200, { message: "Password updated!" });
  }),

  forgotPassword: catchAsync(async (req: Request<object, unknown, { email: string }>, res: Response) => {
    await authService.forgotPassword(req.body.email, req.id);
    respond(res, 200, { message: "If an account exists for that email, a password reset link has been sent." });
  }),

  resetPassword: catchAsync(async (req: Request<{ token: string }, unknown, ResetPasswordInput>, res: Response) => {
    const { user, token } = await authService.resetPassword(req.params.token, req.body, req.id);
    tokenService.setAuthCookie(res, token);
    respond(res, 200, {
      message: "Password reset successfully!",
      data: await sessionUser(res, user._id, user),
      legacyKey: "user",
    });
  }),

  /**
   * Legacy `/user/me/profile/update`: one form carrying login email + profile.
   * Requires a tenant context (set by requireTenantAccess("write")).
   */
  legacyUpdateProfile: catchAsync(async (req: Request<object, unknown, LegacyUpdateProfileInput>, res: Response) => {
    const { email, ...profile } = req.body;
    const userId = req.user!.id;
    if (email || profile.fullName) {
      await User.updateOne(
        { _id: userId },
        { $set: { ...(email && { email }), ...(profile.fullName && { fullName: profile.fullName }) } },
        { runValidators: true }
      ).exec();
    }
    await portfolioProfileService.update(req.tenantContext!, profile, profileFiles(req), actorOf(req));
    respond(res, 200, { message: "Profile updated!", data: await authService.legacyMe(userId), legacyKey: "user" });
  }),
};
