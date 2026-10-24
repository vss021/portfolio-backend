import nodemailer from "nodemailer";

import { env } from "@/config/env";

// Created once and pooled: a transporter per email would redo TLS + SMTP auth each time.
const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_PORT === 465,
  pool: true,
  // Emails are sent inside requests (e.g. moving a lead to Demo): fail fast instead of hanging.
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
  auth: { user: env.SMTP_MAIL, pass: env.SMTP_PASSWORD },
});

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export const mailer = {
  send: async ({ to, subject, text, html }: MailMessage): Promise<void> => {
    await transporter.sendMail({
      from: `"${env.MAIL_FROM_NAME}" <${env.SMTP_MAIL}>`,
      to,
      subject,
      text,
      ...(html ? { html } : {}),
    });
  },
};
