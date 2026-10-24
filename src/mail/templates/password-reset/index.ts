import { type MailTemplate } from "../../types";
import { html } from "./html";
import { text } from "./text";

export interface PasswordResetData {
  name: string;
  resetUrl: string;
  expiresInMinutes: number;
}

/** "Forgot password" link. */
export const passwordReset: MailTemplate<PasswordResetData> = {
  name: "password-reset",
  subject: () => "Reset your dashboard password",
  html,
  text,
};
