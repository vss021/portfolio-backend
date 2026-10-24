import { escape, heading, muted, paragraph, steps, strong } from "../../layout/components";
import { layout } from "../../layout/layout";
import type { LeadApprovedData } from ".";

export const html = (d: LeadApprovedData): string =>
  layout({
    preheader: "Great news: we're setting up your portfolio workspace.",
    body: [
      heading("You're approved 🎉"),
      paragraph(`Hi ${escape(d.name)},`),
      paragraph(
        `Thanks for joining the demo. We're happy to confirm that ${strong(d.portfolioName)} is approved, and we're now setting up your workspace.`,
      ),
      paragraph("<strong>What happens next</strong>"),
      steps([
        "We create your private dashboard.",
        "You receive a second email with your sign-in link and a temporary password.",
        "You add your projects, skills and story, and publish when you're ready.",
      ]),
      muted("Questions in the meantime? Just reply to this email."),
    ].join(""),
    footer: "You're receiving this because you requested a portfolio demo.",
  });
