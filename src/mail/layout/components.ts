import { theme } from "./theme";

/*
 * Building blocks for email HTML: tables and inline styles only, so the
 * output renders the same in Gmail, Outlook and Apple Mail. Every value that
 * comes from data goes through `escape` (or `safeUrl` for links).
 */

const { color, font, mono, radius } = theme;

export const escape = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Only http(s) links are rendered as links; anything else becomes "#". */
export const safeUrl = (url: string): string => (/^https?:\/\//i.test(url) ? escape(url) : "#");

export const heading = (text: string): string =>
  `<h1 style="margin:0 0 16px;font-family:${font};font-size:22px;line-height:30px;font-weight:700;color:${color.text};">${escape(text)}</h1>`;

/** A paragraph. `html` must already be safe (use `escape` / `strong` for data). */
export const paragraph = (html: string): string =>
  `<p style="margin:0 0 16px;font-family:${font};font-size:15px;line-height:24px;color:${color.text};">${html}</p>`;

export const muted = (html: string): string =>
  `<p style="margin:0 0 16px;font-family:${font};font-size:13px;line-height:20px;color:${color.muted};">${html}</p>`;

export const strong = (text: string): string => `<strong>${escape(text)}</strong>`;

/** Bulletproof button (a padded table cell works in Outlook too). */
export const button = (label: string, href: string): string => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
  <tr>
    <td style="border-radius:8px;background:${color.primary};">
      <a href="${safeUrl(href)}" target="_blank" style="display:inline-block;padding:12px 24px;font-family:${font};font-size:15px;font-weight:600;line-height:20px;color:${color.primaryText};text-decoration:none;border-radius:8px;">${escape(label)}</a>
    </td>
  </tr>
</table>`;

/** Label / value rows in a bordered box, e.g. date, time and link of a meeting. */
export const details = (rows: { label: string; value: string; mono?: boolean; html?: boolean }[]): string => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;border:1px solid ${color.border};border-radius:${radius};border-collapse:separate;background:${color.subtle};">
  ${rows
    .map(
      (row, i) => `
  <tr>
    <td style="padding:12px 16px;${i ? `border-top:1px solid ${color.border};` : ""}font-family:${font};font-size:13px;line-height:20px;color:${color.muted};width:38%;vertical-align:top;">${escape(row.label)}</td>
    <td style="padding:12px 16px;${i ? `border-top:1px solid ${color.border};` : ""}font-family:${row.mono ? mono : font};font-size:14px;line-height:20px;color:${color.text};font-weight:600;word-break:break-all;">${row.html ? row.value : escape(row.value)}</td>
  </tr>`,
    )
    .join("")}
</table>`;

/** Highlighted note. `html` must already be safe. */
export const callout = (html: string, tone: "info" | "warn" = "info"): string => {
  const bg = tone === "warn" ? color.warnBg : color.infoBg;
  const border = tone === "warn" ? color.warnBorder : color.infoBorder;
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
  <tr>
    <td style="padding:14px 16px;background:${bg};border:1px solid ${border};border-radius:10px;font-family:${font};font-size:14px;line-height:22px;color:${color.text};">${html}</td>
  </tr>
</table>`;
};

/** Numbered next steps. Items are plain text. */
export const steps = (items: string[]): string => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
  ${items
    .map(
      (item, i) => `
  <tr>
    <td width="32" style="padding:0 0 12px;vertical-align:top;">
      <div style="width:24px;height:24px;border-radius:12px;background:${color.infoBg};color:${color.primary};font-family:${font};font-size:12px;font-weight:700;line-height:24px;text-align:center;">${i + 1}</div>
    </td>
    <td style="padding:2px 0 12px;font-family:${font};font-size:14px;line-height:21px;color:${color.text};">${escape(item)}</td>
  </tr>`,
    )
    .join("")}
</table>`;

export const link = (label: string, href: string): string =>
  `<a href="${safeUrl(href)}" target="_blank" style="color:${color.primary};text-decoration:underline;">${escape(label)}</a>`;

/**
 * "Tuesday, 12 March 2030, 10:30 AM (Asia/Kolkata)". Falls back to UTC for
 * a missing or unknown zone.
 */
export const formatDateTime = (date: Date, timeZone?: string): string => {
  const format = (tz: string) =>
    `${new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: tz,
    }).format(date)} (${tz})`;
  try {
    return format(timeZone || "UTC");
  } catch {
    return format("UTC");
  }
};
