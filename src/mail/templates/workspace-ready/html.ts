import {
  button,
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
    preheader: "Your workspace is set up. Sign in with the password you just chose.",
    body: [
      heading("Your dashboard is ready"),
      paragraph(`Hi ${escape(d.name)},`),
      paragraph(
        `Your workspace ${strong(d.workspaceName)} is set up. Sign in with your email and the password you chose when you accepted the invitation.`,
      ),
      details([{ label: "Sign-in email", value: d.email }]),
      button("Sign in to your dashboard", d.loginUrl),
      paragraph("<strong>Getting started</strong>"),
      steps([
        "Fill in your profile: photo, headline and about.",
        "Add projects, skills and your timeline, then publish.",
        "Connect your site from Site connection.",
      ]),
      muted(
        `Forgot the password you chose? Use "Forgot password" on the sign-in page. Button not working? Copy this link into your browser: ${link(d.loginUrl, d.loginUrl)}`,
      ),
    ].join(""),
    footer: "You're receiving this because a portfolio workspace was created for you.",
  });
