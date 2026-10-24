/**
 * Transactional email: shared layout + one folder per template. Callers pass
 * plain data (this folder never imports modules), e.g.
 *
 *   await mailService.send(demoScheduled, lead.email, { name, portfolioName, scheduledAt });
 */
export { mailService, renderMail } from "./mail.service";
export * from "./templates";
export type { MailResult, MailTemplate, RenderedMail } from "./types";
