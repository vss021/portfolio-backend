import { env } from "@/config/env";
import { demoScheduled, leadApproved, type MailResult, mailService, workspaceReady } from "@/mail";

import { type ILead } from "./lead.model";

type LeadLike = Pick<ILead, "name" | "email" | "portfolioName" | "timezone" | "demo">;

/** What was emailed, for the lead's activity timeline. */
export interface SentEmail {
  label: string;
  to: string;
  result: MailResult;
}

const loginUrl = (): string => `${env.DASHBOARD_URL.replace(/\/$/, "")}/login`;

/**
 * Emails sent to a prospect as their lead moves through onboarding. Each
 * returns what happened; the service records it on the lead's timeline.
 * Templates live in src/mail/templates/.
 */
export const leadNotifications = {
  /** Entering Demo, or the demo's time/link changed (`updated`). Skipped without a time. */
  async demoScheduled(lead: LeadLike, updated = false): Promise<SentEmail | null> {
    if (!lead.demo?.scheduledAt) return null;
    const result = await mailService.send(demoScheduled, lead.email, {
      name: lead.name,
      portfolioName: lead.portfolioName,
      scheduledAt: lead.demo.scheduledAt,
      timeZone: lead.demo.timezone ?? lead.timezone,
      meetingUrl: lead.demo.meetingUrl || undefined,
      updated,
    });
    return { label: updated ? "Demo update" : "Demo invitation", to: lead.email, result };
  },

  async approved(lead: LeadLike): Promise<SentEmail> {
    const result = await mailService.send(leadApproved, lead.email, {
      name: lead.name,
      portfolioName: lead.portfolioName,
    });
    return { label: "Approval email", to: lead.email, result };
  },

  /** Sign-in link + temporary password, sent once the workspace exists. */
  async workspaceReady(input: {
    name: string;
    workspaceName: string;
    email: string;
    temporaryPassword: string;
  }): Promise<SentEmail> {
    const result = await mailService.send(workspaceReady, input.email, { ...input, loginUrl: loginUrl() });
    return { label: "Sign-in details", to: input.email, result };
  },
};
