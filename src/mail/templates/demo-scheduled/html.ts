import {
  button,
  callout,
  details,
  escape,
  formatDateTime,
  heading,
  link,
  muted,
  paragraph,
  strong,
} from "../../layout/components";
import { layout } from "../../layout/layout";
import type { DemoScheduledData } from ".";

export const html = (d: DemoScheduledData): string => {
  const when = formatDateTime(d.scheduledAt, d.timeZone);
  return layout({
    preheader: `${d.updated ? "New details for" : "See you on"} ${when}`,
    body: [
      heading(d.updated ? "Your demo has been updated" : "Your demo is scheduled"),
      paragraph(`Hi ${escape(d.name)},`),
      paragraph(
        d.updated
          ? `The details of your demo for ${strong(d.portfolioName)} have changed. Here is the latest:`
          : `Thanks for your interest in a portfolio for ${strong(d.portfolioName)}. We'd love to walk you through it. Here are the details:`,
      ),
      details([
        { label: "When", value: when },
        { label: "Duration", value: "About 30 minutes" },
        d.meetingUrl
          ? { label: "Meeting link", value: link(d.meetingUrl, d.meetingUrl), html: true }
          : { label: "Meeting link", value: "We'll send it before the call" },
      ]),
      d.meetingUrl ? button("Join the meeting", d.meetingUrl) : "",
      callout("Have a few examples of work you'd like to show handy. It helps us tailor the demo to you."),
      muted("Need a different time? Just reply to this email and we'll find one that works."),
    ].join(""),
    footer: "You're receiving this because you requested a demo on our booking page.",
  });
};
