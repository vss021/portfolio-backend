import { type Request, type Response } from "express";

import { actorOf, asyncHandler, respond } from "@/shared/http";

import { type ChangePasswordInput, type LoginInput, type ResetPasswordInput } from "./auth.schemas";
import { authService } from "./auth.service";
import { sessionCookie } from "./session-cookie";

export const authController = {
  login: asyncHandler(async (req: Request<object, unknown, LoginInput>, res: Response) => {
    const { user, token } = await authService.login(req.body, actorOf(req));
    sessionCookie.set(res, token);
    respond(res, 200, { message: "Login successful!", data: user });
  }),

  logout: (_req: Request, res: Response): void => {
    sessionCookie.clear(res);
    respond(res, 200, { message: "Logged out successfully." });
  },

  me: asyncHandler(async (req: Request, res: Response) => {
    respond(res, 200, { data: await authService.me(req.user!.id) });
  }),

  changePassword: asyncHandler(async (req: Request<object, unknown, ChangePasswordInput>, res: Response) => {
    const { token } = await authService.changePassword(req.user!.id, req.body, actorOf(req));
    sessionCookie.set(res, token);
    respond(res, 200, { message: "Password updated!" });
  }),

  forgotPassword: asyncHandler(async (req: Request<object, unknown, { email: string }>, res: Response) => {
    await authService.requestPasswordReset(req.body.email, actorOf(req));
    respond(res, 200, {
      message: "If an account exists for that email, a password reset link has been sent.",
    });
  }),

  resetPassword: asyncHandler(
    async (req: Request<{ token: string }, unknown, ResetPasswordInput>, res: Response) => {
      const { user, token } = await authService.resetPassword(req.params.token, req.body, actorOf(req));
      sessionCookie.set(res, token);
      respond(res, 200, { message: "Password reset successfully!", data: user });
    },
  ),
};
