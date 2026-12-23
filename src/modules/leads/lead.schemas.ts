import { z } from "zod";

import { email, listQuerySchema, objectId, password, requiredText } from "@/shared/validation";

import { DEMO_STATUS, LEAD_STAGE_VALUES } from "./lead.policy";

/** Bump when the privacy notice shown on the booking form changes. */
export const CURRENT_CONSENT_VERSION = "2026-10";

const optionalText = (max: number) => z.string().trim().max(max).optional();
const MAX_DEMO_LEAD_DAYS = 365;

const dateInput = z.coerce.date({ error: "Invalid date." });

/** A demo time must be in the future (5 min grace for clock skew) and within a year. */
const futureDate = dateInput.refine(
  (d) => d.getTime() > Date.now() - 5 * 60_000 && d.getTime() < Date.now() + MAX_DEMO_LEAD_DAYS * 86_400_000,
  "Choose a date and time in the future (within a year).",
);

/** Public booking form (`/booking`). */
export const bookingSchema = z.object({
  name: requiredText("Name", 100, 2),
  email,
  phone: z
    .union([
      z.literal(""),
      z
        .string()
        .trim()
        .regex(/^\+?[\d\s\-()]{7,20}$/, "Please provide a valid phone number."),
    ])
    .optional(),
  portfolioName: requiredText("Portfolio / brand name", 120, 2),
  profession: optionalText(120),
  message: optionalText(3000),
  preferredDemoAt: futureDate.optional(),
  timezone: optionalText(60),
  consent: z.literal(true, { error: "You must accept the privacy notice." }),
  // Honeypot: hidden on the form, filled only by bots.
  website: z.string().max(200).optional(),
});

export const listLeadsSchema = listQuerySchema(
  ["createdAt", "updatedAt", "name", "demo.scheduledAt"] as const,
  {
    sort: "-createdAt",
    limit: 25,
  },
).extend({
  stage: z.enum(LEAD_STAGE_VALUES).optional(),
  assignee: z.union([z.literal("me"), objectId]).optional(),
});

const demoSchema = z
  .object({
    // Admins may record past demos (e.g. logging one after the fact).
    scheduledAt: dateInput.optional(),
    timezone: optionalText(60),
    meetingUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/ })]).optional(),
    status: z.enum(DEMO_STATUS).optional(),
    outcome: optionalText(2000),
  })
  .strict();

export const changeStageSchema = z.object({
  stage: z.enum(LEAD_STAGE_VALUES),
  /** Required when entering on_hold / no_response / rejected / cancelled. */
  reason: optionalText(1000),
  /** Contact attempt details (required when entering `contacted`). */
  note: optionalText(2000),
  /** Demo details (scheduling required when entering `demo`; completion before `approved`). */
  demo: demoSchema.optional(),
});

export const updateLeadSchema = z
  .object({
    assigneeUserId: z.union([z.literal(null), objectId]),
    demo: demoSchema,
  })
  .partial();

export const addActivitySchema = z.object({
  type: z.enum(["note", "call", "email", "meeting"]),
  note: requiredText("Note", 2000),
});

export const noteParamsSchema = z.object({ id: objectId, noteId: objectId });

export const addNoteSchema = z.object({ body: requiredText("Note", 5000) }).strict();

export const updateNoteSchema = z
  .object({ body: requiredText("Note", 5000).optional(), pinned: z.boolean().optional() })
  .strict()
  .refine((v) => v.body !== undefined || v.pinned !== undefined, { message: "Nothing to update." });

/** The emailed invitation token: 32 random bytes, hex. */
export const invitationParamsSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/i, "This invitation link is not valid."),
});

/** Accepting an invitation: the client chooses their own password (none is ever emailed). */
export const acceptInvitationSchema = z.object({ password });

export type BookingInput = z.infer<typeof bookingSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
export type ListLeadsQuery = z.infer<typeof listLeadsSchema>;
export type ChangeStageInput = z.infer<typeof changeStageSchema>;
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;
export type AddActivityInput = z.infer<typeof addActivitySchema>;
export type AddNoteInput = z.infer<typeof addNoteSchema>;
export type UpdateNoteInput = z.infer<typeof updateNoteSchema>;
