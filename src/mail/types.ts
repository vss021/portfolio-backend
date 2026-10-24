/**
 * One email. Each template lives in its own folder under templates/:
 *   index.ts  data type + subject
 *   html.ts   HTML body (built from layout/components)
 *   text.ts   plain-text version (shown by clients that block HTML; helps deliverability)
 */
export interface MailTemplate<Data> {
  /** Stable id, used in logs and the preview CLI. */
  name: string;
  subject: (data: Data) => string;
  html: (data: Data) => string;
  text: (data: Data) => string;
}

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

export interface MailResult {
  sent: boolean;
  /** Short, non-sensitive reason when `sent` is false. */
  error?: string;
}
