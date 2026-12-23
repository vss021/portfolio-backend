import { type MailTemplate } from "../../types";
import { html } from "./html";
import { text } from "./text";

export interface WorkspaceReadyData {
  name: string;
  workspaceName: string;
  email: string;
  loginUrl: string;
}

/**
 * Sent when an approved lead's workspace is provisioned. The client chose
 * their password on the invitation page, so this email never carries
 * credentials: only the sign-in email and link.
 */
export const workspaceReady: MailTemplate<WorkspaceReadyData> = {
  name: "workspace-ready",
  subject: (d) => `Your ${d.workspaceName} dashboard is ready`,
  html,
  text,
};
