import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { authLimiter } from "../middlewares/rateLimit.middleware";
import { validate } from "../middlewares/validate.middleware";
import { authController } from "../modules/auth/auth.controller";
import * as v from "../modules/auth/auth.validation";

/** /api/v1/auth: identity and session for both Super Admins and Client Admins. */
const router = Router();

router.post("/login", authLimiter, validate({ body: v.loginSchema }), authController.login);
router.post("/logout", authController.logout);
router.get("/me", authenticate, authController.me);
router.put("/password", authenticate, validate({ body: v.updatePasswordSchema }), authController.updatePassword);
router.post("/password/forgot", authLimiter, validate({ body: v.forgotPasswordSchema }), authController.forgotPassword);
router.post(
  "/password/reset/:token",
  authLimiter,
  validate({ params: v.resetPasswordParamsSchema, body: v.resetPasswordSchema }),
  authController.resetPassword
);

export default router;
