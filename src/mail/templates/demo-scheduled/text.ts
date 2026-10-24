import { formatDateTime } from "../../layout/components";
import type { DemoScheduledData } from ".";

export const text = (d: DemoScheduledData): string =>
  [
    `Hi ${d.name},`,
    "",
    d.updated
      ? `The details of your demo for ${d.portfolioName} have changed. Here is the latest:`
      : `Thanks for your interest in a portfolio for ${d.portfolioName}. Here are your demo details:`,
    "",
    `When:          ${formatDateTime(d.scheduledAt, d.timeZone)}`,
    "Duration:      About 30 minutes",
    `Meeting link:  ${d.meetingUrl ?? "We'll send it before the call"}`,
    "",
    "Need a different time? Just reply to this email.",
  ].join("\n");
