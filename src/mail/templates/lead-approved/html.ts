import {
  button,
  callout,
  escape,
  formatDateTime,
  heading,
  link,
  muted,
  paragraph,
  steps,
  strong,
} from "../../layout/components";
import { layout } from "../../layout/layout";
import type { LeadApprovedData } from ".";

export const html = (d: LeadApprovedData): string =>
  layout({
    preheader: "Accept your invitation and we'll set up your portfolio workspace.",
    body: [
      heading("You're approved 🎉"),
      paragraph(`Hi ${escape(d.name)},`),
      paragraph(
        `Thanks for joining the demo. ${strong(d.portfolioName)} is approved. Accept the invitation below and we'll create your workspace right away.`,
      ),
      button("Accept invitation", d.acceptUrl),
      callout(`This invitation is personal and expires on ${strong(formatDateTime(d.expiresAt))}.`),
      paragraph("<strong>What happens next</strong>"),
      steps([
        "Accept the invitation.",
        "Your dashboard is created and your sign-in details arrive by email.",
        "Add your projects, skills and story, and publish when you're ready.",
      ]),
      muted(`Button not working? Copy this link into your browser: ${link(d.acceptUrl, d.acceptUrl)}`),
      muted("Questions? Just reply to this email."),
    ].join(""),
    footer: "You're receiving this because you requested a portfolio demo.",
  });
