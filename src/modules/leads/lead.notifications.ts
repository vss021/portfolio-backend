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

const dashboardUrl = (path: string): string => `${env.DASHBOARD_URL.replace(/\/$/, "")}${path}`;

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

  /** Approval + one-time invitation link (accepting it creates the workspace). */
  async approved(lead: LeadLike, invitation: { token: string; expiresAt: Date }): Promise<SentEmail> {
    const result = await mailService.send(leadApproved, lead.email, {
      name: lead.name,
      portfolioName: lead.portfolioName,
      acceptUrl: dashboardUrl(`/invite/${invitation.token}`),
      expiresAt: invitation.expiresAt,
    });
    return { label: "Invitation", to: lead.email, result };
  },

  /** Sign-in link + temporary password, sent once the client accepted and the workspace exists. */
  async workspaceReady(input: {
    name: string;
    workspaceName: string;
    email: string;
    temporaryPassword: string;
  }): Promise<SentEmail> {
    const result = await mailService.send(workspaceReady, input.email, {
      ...input,
      loginUrl: dashboardUrl("/login"),
    });
    return { label: "Sign-in details", to: input.email, result };
  },
};
