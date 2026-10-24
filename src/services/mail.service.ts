import nodemailer from "nodemailer";
import { env } from "../config/env";

// Created once and pooled; building a transporter per email re-does the
// TLS handshake + SMTP auth every time.
const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_PORT === 465,
  pool: true,
  auth: { user: env.SMTP_MAIL, pass: env.SMTP_PASSWORD },
});

export interface MailOptions {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export const mailService = {
  async send({ to, subject, text, html }: MailOptions): Promise<void> {
    await transporter.sendMail({
      from: `"Portfolio" <${env.SMTP_MAIL}>`,
      to,
      subject,
      text,
      ...(html ? { html } : {}),
    });
  },
};
