import type { WorkspaceReadyData } from ".";

export const text = (d: WorkspaceReadyData): string =>
  [
    `Hi ${d.name},`,
    "",
    `Your workspace "${d.workspaceName}" is set up. Sign in with your email and the`,
    "password you chose when you accepted the invitation.",
    "",
    `  Sign-in email:  ${d.email}`,
    "",
    `Sign in: ${d.loginUrl}`,
    "",
    "Getting started:",
    "  1. Fill in your profile: photo, headline and about.",
    "  2. Add projects, skills and your timeline, then publish.",
    "  3. Connect your site from Site connection.",
    "",
    'Forgot the password you chose? Use "Forgot password" on the sign-in page.',
  ].join("\n");
