import { type MailTemplate } from "../../types";
import { html } from "./html";
import { text } from "./text";

export interface LeadApprovedData {
  name: string;
  portfolioName: string;
  /** One-time link; accepting it creates the workspace. */
  acceptUrl: string;
  expiresAt: Date;
}

/** Sent when a lead moves to Approved: an invitation the client accepts to get their workspace. */
export const leadApproved: MailTemplate<LeadApprovedData> = {
  name: "lead-approved",
  subject: () => "You're approved! Accept your invitation",
  html,
  text,
};
