import { type MailTemplate } from "../../types";
import { html } from "./html";
import { text } from "./text";

export interface WorkspaceReadyData {
  name: string;
  workspaceName: string;
  email: string;
  temporaryPassword: string;
  loginUrl: string;
}

/** Sent when an approved lead's workspace is provisioned: sign-in link + temporary password. */
export const workspaceReady: MailTemplate<WorkspaceReadyData> = {
  name: "workspace-ready",
  subject: (d) => `Your ${d.workspaceName} dashboard is ready`,
  html,
  text,
};
