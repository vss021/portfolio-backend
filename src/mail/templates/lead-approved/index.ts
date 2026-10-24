import { type MailTemplate } from "../../types";
import { html } from "./html";
import { text } from "./text";

export interface LeadApprovedData {
  name: string;
  portfolioName: string;
}

/** Sent when a lead moves to Approved (after a successful demo). */
export const leadApproved: MailTemplate<LeadApprovedData> = {
  name: "lead-approved",
  subject: () => "You're approved! Your workspace is on its way",
  html,
  text,
};
