import { Router } from "express";

import { authLimiter } from "@/shared/http/middleware/rate-limit";
import { validate } from "@/shared/http/middleware/validate";

import { authController } from "./auth.controller";
import { authenticate } from "./auth.middleware";
import * as schemas from "./auth.schemas";

/** Mounted at /api/v1/auth: identity and session for every account type. */
export const authRouter = Router()
  .post("/login", authLimiter, validate({ body: schemas.loginSchema }), authController.login)
  .post("/logout", authController.logout)
  .post("/logout-all", authenticate, authController.logoutAll)
  .get("/me", authenticate, authController.me)
  .put(
    "/password",
    authenticate,
    validate({ body: schemas.changePasswordSchema }),
    authController.changePassword,
  )
  .post(
    "/password/forgot",
    authLimiter,
    validate({ body: schemas.forgotPasswordSchema }),
    authController.forgotPassword,
  )
  .post(
    "/password/reset/:token",
    authLimiter,
    validate({ params: schemas.resetTokenParamsSchema, body: schemas.resetPasswordSchema }),
    authController.resetPassword,
  );
