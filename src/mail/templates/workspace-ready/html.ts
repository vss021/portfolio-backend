import {
  button,
  callout,
  details,
  escape,
  heading,
  link,
  muted,
  paragraph,
  steps,
  strong,
} from "../../layout/components";
import { layout } from "../../layout/layout";
import type { WorkspaceReadyData } from ".";

export const html = (d: WorkspaceReadyData): string =>
  layout({
    preheader: "Your sign-in details are inside. Change your password after signing in.",
    body: [
      heading("Your dashboard is ready"),
      paragraph(`Hi ${escape(d.name)},`),
      paragraph(
        `Your workspace ${strong(d.workspaceName)} is set up. Use the details below to sign in and start building your portfolio.`,
      ),
      details([
        { label: "Sign-in email", value: d.email },
        { label: "Temporary password", value: d.temporaryPassword, mono: true },
      ]),
      button("Sign in to your dashboard", d.loginUrl),
      callout(
        "<strong>Keep this password private.</strong> It's temporary: please change it right after signing in (Settings → My profile → Password).",
        "warn",
      ),
      paragraph("<strong>Getting started</strong>"),
      steps([
        "Sign in and change your password.",
        "Fill in your profile: photo, headline and about.",
        "Add projects, skills and your timeline, then publish.",
      ]),
      muted(`Button not working? Copy this link into your browser: ${link(d.loginUrl, d.loginUrl)}`),
    ].join(""),
    footer: "You're receiving this because a portfolio workspace was created for you.",
  });
