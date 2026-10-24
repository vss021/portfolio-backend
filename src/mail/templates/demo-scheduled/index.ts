import { type MailTemplate } from "../../types";
import { html } from "./html";
import { text } from "./text";

export interface DemoScheduledData {
  name: string;
  portfolioName: string;
  scheduledAt: Date;
  /** IANA zone the time is shown in (the prospect's, from the booking form). */
  timeZone?: string | undefined;
  meetingUrl?: string | undefined;
  /** True when an already scheduled demo moved or got a new link. */
  updated?: boolean;
}

/** Sent when a lead enters the Demo stage, and again if its time or link changes. */
export const demoScheduled: MailTemplate<DemoScheduledData> = {
  name: "demo-scheduled",
  subject: (d) => (d.updated ? "Updated: your portfolio demo" : "Your portfolio demo is scheduled"),
  html,
  text,
};
