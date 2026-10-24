import type { WorkspaceReadyData } from ".";

export const text = (d: WorkspaceReadyData): string =>
  [
    `Hi ${d.name},`,
    "",
    `Your workspace "${d.workspaceName}" is set up. Sign in with:`,
    "",
    `  Sign-in email:       ${d.email}`,
    `  Temporary password:  ${d.temporaryPassword}`,
    "",
    `Sign in: ${d.loginUrl}`,
    "",
    "Keep this password private. It's temporary: please change it right after signing in",
    "(Settings → My profile → Password).",
    "",
    "Getting started:",
    "  1. Sign in and change your password.",
    "  2. Fill in your profile: photo, headline and about.",
    "  3. Add projects, skills and your timeline, then publish.",
  ].join("\n");
