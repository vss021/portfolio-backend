/**
 * Renders every email template with sample data into .mail-preview/ so the
 * design can be checked in a browser. Sends nothing, needs no database.
 *
 *   npm run mail:preview
 */
import fs from "fs";
import path from "path";

import {
  demoScheduled,
  leadApproved,
  type MailTemplate,
  passwordReset,
  renderMail,
  workspaceReady,
} from "@/mail";

const outDir = path.resolve(process.cwd(), ".mail-preview");
const inAWeek = new Date(Date.now() + 7 * 24 * 3600 * 1000);

const samples: [MailTemplate<never>, unknown][] = [
  [
    demoScheduled,
    {
      name: "Jane Prospect",
      portfolioName: "Jane Designs",
      scheduledAt: inAWeek,
      timeZone: "Asia/Kolkata",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
    },
  ],
  [
    leadApproved,
    {
      name: "Jane Prospect",
      portfolioName: "Jane Designs",
      acceptUrl: "http://localhost:5173/invite/3f9c0d2e7b",
      expiresAt: new Date(Date.now() + 14 * 24 * 3600 * 1000),
    },
  ],
  [
    workspaceReady,
    {
      name: "Jane Prospect",
      workspaceName: "Jane Designs",
      email: "jane@example.com",
      temporaryPassword: "Tmp-Xy7pQ2rLm9a",
      loginUrl: "http://localhost:5173/login",
    },
  ],
  [
    passwordReset,
    { name: "Jane Prospect", resetUrl: "http://localhost:5173/password/reset/abc123", expiresInMinutes: 15 },
  ],
];

fs.mkdirSync(outDir, { recursive: true });
const links: string[] = [];
for (const [template, data] of samples) {
  const mail = renderMail(template, data as never);
  fs.writeFileSync(path.join(outDir, `${template.name}.html`), mail.html);
  fs.writeFileSync(path.join(outDir, `${template.name}.txt`), `Subject: ${mail.subject}\n\n${mail.text}\n`);
  links.push(
    `<li><a href="${template.name}.html">${template.name}</a> · ${mail.subject} (<a href="${template.name}.txt">text</a>)</li>`,
  );
}
fs.writeFileSync(
  path.join(outDir, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>Email previews</title><body style="font-family:sans-serif;padding:24px"><h1>Email previews</h1><ul>${links.join("")}</ul></body>`,
);
console.log(`✅  ${samples.length} templates rendered to ${outDir}${path.sep}index.html`);
