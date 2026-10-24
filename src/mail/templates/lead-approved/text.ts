import type { LeadApprovedData } from ".";

export const text = (d: LeadApprovedData): string =>
  [
    `Hi ${d.name},`,
    "",
    `Thanks for joining the demo. ${d.portfolioName} is approved, and we're now setting up your workspace.`,
    "",
    "What happens next:",
    "  1. We create your private dashboard.",
    "  2. You receive a second email with your sign-in link and a temporary password.",
    "  3. You add your projects, skills and story, and publish when you're ready.",
    "",
    "Questions in the meantime? Just reply to this email.",
  ].join("\n");
