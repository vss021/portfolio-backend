/**
 * Sales/onboarding lifecycle of a lead (PRD §4.1).
 *
 *   new_request → contacted → demo → approved → completed
 *        └──────────┴──────────┴────────┴──→ on_hold | no_response   (reversible)
 *        └──────────┴──────────┴────────┴──→ rejected | cancelled    (terminal)
 *
 * Kept separate from the tenant service lifecycle (tenants/tenant.policy.ts).
 */
export const LEAD_STAGE = {
  NEW_REQUEST: "new_request",
  CONTACTED: "contacted",
  DEMO: "demo",
  APPROVED: "approved",
  COMPLETED: "completed",
  ON_HOLD: "on_hold",
  NO_RESPONSE: "no_response",
  REJECTED: "rejected",
  CANCELLED: "cancelled",
} as const;

export type LeadStage = (typeof LEAD_STAGE)[keyof typeof LEAD_STAGE];
export const LEAD_STAGE_VALUES = Object.values(LEAD_STAGE) as [LeadStage, ...LeadStage[]];

const S = LEAD_STAGE;

/** The happy path, in order (board columns follow this order). */
export const PIPELINE_STAGES: readonly LeadStage[] = [
  S.NEW_REQUEST,
  S.CONTACTED,
  S.DEMO,
  S.APPROVED,
  S.COMPLETED,
];
/** Paused stages remember where they came from and can resume there. */
export const PAUSED_STAGES: readonly LeadStage[] = [S.ON_HOLD, S.NO_RESPONSE];
export const TERMINAL_STAGES: readonly LeadStage[] = [S.COMPLETED, S.REJECTED, S.CANCELLED];

const EXITS = [S.ON_HOLD, S.NO_RESPONSE, S.REJECTED, S.CANCELLED] as const;

/**
 * Allowed manual transitions. `completed` is reachable only when the client
 * accepts their invitation (which provisions the workspace), never by a stage change. Paused stages may also resume to
 * the stage they were paused from (checked in the service).
 */
export const LEAD_TRANSITIONS: Readonly<Record<LeadStage, readonly LeadStage[]>> = {
  [S.NEW_REQUEST]: [S.CONTACTED, ...EXITS],
  [S.CONTACTED]: [S.DEMO, ...EXITS],
  [S.DEMO]: [S.APPROVED, ...EXITS],
  [S.APPROVED]: [S.ON_HOLD, S.CANCELLED],
  [S.ON_HOLD]: [S.REJECTED, S.CANCELLED],
  [S.NO_RESPONSE]: [S.REJECTED, S.CANCELLED],
  [S.COMPLETED]: [],
  [S.REJECTED]: [],
  [S.CANCELLED]: [],
};

/** Stages that require a written reason to enter. */
export const REASON_REQUIRED: readonly LeadStage[] = [S.ON_HOLD, S.NO_RESPONSE, S.REJECTED, S.CANCELLED];

export const DEMO_STATUS = ["scheduled", "completed", "no_show", "cancelled"] as const;
export type DemoStatus = (typeof DEMO_STATUS)[number];

export const ACTIVITY_TYPES = [
  "created",
  "note",
  "call",
  "email",
  "meeting",
  "stage_change",
  "demo_updated",
  "provisioned",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
