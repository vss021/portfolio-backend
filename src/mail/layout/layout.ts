import { escape } from "./components";
import { theme } from "./theme";

const { color, font, width, radius, brand } = theme;

interface LayoutOptions {
  /** Inbox preview line (hidden in the body). */
  preheader: string;
  /** Inner HTML, already escaped (built from ./components). */
  body: string;
  /** Small print under the card, e.g. why the recipient got this email. */
  footer?: string;
}

/**
 * The shell every email shares: brand header, white card, footer. Centered,
 * 560px wide, full width on phones.
 */
export const layout = ({ preheader, body, footer }: LayoutOptions): string => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light">
  <title>${escape(brand)}</title>
</head>
<body style="margin:0;padding:0;background:${color.page};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escape(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${color.page};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${width}px;">
          <tr>
            <td style="padding:0 4px 20px;font-family:${font};font-size:16px;font-weight:700;color:${color.text};">
              <span style="display:inline-block;width:28px;height:28px;margin-right:8px;border-radius:8px;background:${color.primary};color:${color.primaryText};font-size:14px;line-height:28px;text-align:center;vertical-align:middle;">${escape(brand.charAt(0).toUpperCase())}</span>
              <span style="vertical-align:middle;">${escape(brand)}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;background:${color.card};border:1px solid ${color.border};border-radius:${radius};">
              ${body}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 4px 0;font-family:${font};font-size:12px;line-height:18px;color:${color.muted};">
              ${footer ? `${footer}<br><br>` : ""}&copy; ${new Date().getFullYear()} ${escape(brand)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
