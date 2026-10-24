import type { PasswordResetData } from ".";

export const text = (d: PasswordResetData): string =>
  [
    `Hi ${d.name},`,
    "",
    `Use the link below to reset your dashboard password. It works once and expires in ${d.expiresInMinutes} minutes.`,
    "",
    d.resetUrl,
    "",
    "Didn't ask for this? You can ignore this email; your password stays the same.",
  ].join("\n");
