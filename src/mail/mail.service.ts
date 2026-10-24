import { logger } from "@/shared/infra/logger";
import { mailer } from "@/shared/infra/mailer";

import { type MailResult, type MailTemplate, type RenderedMail } from "./types";

export const renderMail = <Data>(template: MailTemplate<Data>, data: Data): RenderedMail => ({
  subject: template.subject(data),
  html: template.html(data),
  text: template.text(data),
});

/**
 * Renders a template and sends it. Never throws: a mail failure must not undo
 * the business action that triggered it, so callers get `{ sent: false }` and
 * decide how to surface it (e.g. a lead activity entry).
 */
export const mailService = {
  async send<Data>(template: MailTemplate<Data>, to: string, data: Data): Promise<MailResult> {
    try {
      await mailer.send({ to, ...renderMail(template, data) });
      logger.info(`Email "${template.name}" sent`, { template: template.name });
      return { sent: true };
    } catch (err) {
      // No recipient or body in logs: they can contain personal data or a password.
      logger.error(`Email "${template.name}" failed`, { template: template.name, err });
      return { sent: false, error: err instanceof Error ? err.message.slice(0, 200) : "Unknown error" };
    }
  },
};
