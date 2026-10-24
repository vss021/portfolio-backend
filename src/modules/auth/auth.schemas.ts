import { z } from "zod";

import { email, password } from "@/shared/validation";

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Password is required.").max(128),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required."),
    newPassword: password,
    confirmNewPassword: z.string().min(1, "Please confirm the new password."),
  })
  .refine((d) => d.newPassword === d.confirmNewPassword, {
    message: "New password and confirm password do not match.",
    path: ["confirmNewPassword"],
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    message: "New password must be different from the current password.",
    path: ["newPassword"],
  });

export const forgotPasswordSchema = z.object({ email });

export const resetTokenParamsSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/i, "Reset token is invalid or has expired."),
});

export const resetPasswordSchema = z
  .object({ password, confirmPassword: z.string().min(1, "Please confirm the password.") })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
