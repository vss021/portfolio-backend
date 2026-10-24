import { button, escape, heading, link, muted, paragraph } from "../../layout/components";
import { layout } from "../../layout/layout";
import type { PasswordResetData } from ".";

export const html = (d: PasswordResetData): string =>
  layout({
    preheader: `This link expires in ${d.expiresInMinutes} minutes.`,
    body: [
      heading("Reset your password"),
      paragraph(`Hi ${escape(d.name)},`),
      paragraph(
        `We received a request to reset your dashboard password. The link below works once and expires in <strong>${d.expiresInMinutes} minutes</strong>.`,
      ),
      button("Choose a new password", d.resetUrl),
      muted("Didn't ask for this? You can ignore this email; your password stays the same."),
      muted(`Button not working? Copy this link into your browser: ${link(d.resetUrl, d.resetUrl)}`),
    ].join(""),
    footer: "You're receiving this because someone asked to reset the password for this account.",
  });
