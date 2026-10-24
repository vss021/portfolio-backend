/** Leads module: booking requests and the sales/onboarding lifecycle up to a provisioned workspace. */
export { type ILead } from "./lead.model";
export {
  LEAD_STAGE,
  LEAD_STAGE_VALUES,
  LEAD_TRANSITIONS,
  type LeadStage,
  PAUSED_STAGES,
  PIPELINE_STAGES,
} from "./lead.policy";
export { adminLeadRouter, publicBookingRouter, publicInvitationRouter } from "./lead.routes";
export { leadService } from "./lead.service";
