import { formatDateTime } from "../../layout/components";
import type { LeadApprovedData } from ".";

export const text = (d: LeadApprovedData): string =>
  [
    `Hi ${d.name},`,
    "",
    `Thanks for joining the demo. ${d.portfolioName} is approved.`,
    "Accept your invitation and we'll create your workspace right away:",
    "",
    d.acceptUrl,
    "",
    `This invitation is personal and expires on ${formatDateTime(d.expiresAt)}.`,
    "",
    "What happens next:",
    "  1. Accept the invitation.",
    "  2. Your dashboard is created and your sign-in details arrive by email.",
    "  3. Add your projects, skills and story, and publish when you're ready.",
    "",
    "Questions? Just reply to this email.",
  ].join("\n");
