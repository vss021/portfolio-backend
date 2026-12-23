import crypto from "crypto";
import { type FilterQuery, Types, type UpdateQuery } from "mongoose";

import { profileService, slugify } from "@/modules/portfolio";
import { TENANT_STATUS, tenantKeyService, tenantService } from "@/modules/tenants";
import { userService } from "@/modules/users";
import { BaseRepository } from "@/shared/database";
import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";
import { logger } from "@/shared/infra/logger";
import { ROLES } from "@/shared/rbac";
import { searchFilter, toSort } from "@/shared/validation";

import { type ILead, type ILeadActivity, type ILeadNote, Lead } from "./lead.model";
import { leadNotifications, type SentEmail } from "./lead.notifications";
import {
  LEAD_STAGE,
  LEAD_STAGE_VALUES,
  LEAD_TRANSITIONS,
  type LeadStage,
  PAUSED_STAGES,
  REASON_REQUIRED,
} from "./lead.policy";
import {
  type AddActivityInput,
  type AddNoteInput,
  type BookingInput,
  type ChangeStageInput,
  CURRENT_CONSENT_VERSION,
  type ListLeadsQuery,
  type UpdateLeadInput,
  type UpdateNoteInput,
} from "./lead.schemas";

const repo = new BaseRepository<ILead>(Lead);

const DUPLICATE_WINDOW_DAYS = 30;
const BOARD_COLUMN_LIMIT = 50;
const LIST_SELECT = "-__v -activities -notes -internalNotes";
const OPEN_STAGES: LeadStage[] = LEAD_STAGE_VALUES.filter(
  (s) => !([LEAD_STAGE.COMPLETED, LEAD_STAGE.REJECTED, LEAD_STAGE.CANCELLED] as LeadStage[]).includes(s),
);

/**
 * Growth bounds for the arrays embedded in a lead (MongoDB documents are
 * capped at 16 MB). Notes are written by people: past the cap a new note is
 * refused. Activities are mostly written by the system (stage changes,
 * emails), so refusing would break business flows: the timeline instead keeps
 * the newest MAX_LEAD_ACTIVITIES entries and drops the oldest.
 */
export const MAX_LEAD_NOTES = 500;
export const MAX_LEAD_ACTIVITIES = 1000;

const activityEntry = (
  type: ILeadActivity["type"],
  actor: Actor,
  extra: Partial<ILeadActivity> = {},
): ILeadActivity => ({
  type,
  createdAt: new Date(),
  ...(actor.userId && { actorUserId: new Types.ObjectId(actor.userId) }),
  ...extra,
});

/** `$push` operand appending one activity while keeping only the newest MAX_LEAD_ACTIVITIES. */
const activity = (...args: Parameters<typeof activityEntry>) => ({
  $each: [activityEntry(...args)],
  $slice: -MAX_LEAD_ACTIVITIES,
});

const emit = (type: string, actor: Actor, leadId: string, metadata?: Record<string, string>) =>
  eventBus.publish({ type, actor, target: { type: "Lead", id: leadId }, ...(metadata && { metadata }) });

/** One-time, idempotent: the old single `internalNotes` text becomes the first note. */
const convertLegacyNote = async (id: string, body: string, at?: Date) => {
  await Lead.updateOne(
    { _id: id, internalNotes: { $exists: true }, "notes.0": { $exists: false } },
    {
      $push: { notes: { body: body.trim().slice(0, 5000), pinned: false, createdAt: at ?? new Date() } },
      $unset: { internalNotes: 1 },
    },
  ).exec();
};

/**
 * Puts the outcome of an email on the lead's timeline, so the team can see it
 * went out (or didn't). Never throws: it runs after the business change is
 * committed (for provisioning, a throw here would trigger the rollback).
 */
const recordEmail = async (id: string, actor: Actor, email: SentEmail | null): Promise<void> => {
  if (!email) return;
  const note = email.result.sent
    ? `${email.label} emailed to ${email.to}`
    : `${email.label} could not be emailed to ${email.to}. Check the mail settings and contact them directly.`;
  try {
    await Lead.updateOne({ _id: id }, { $push: { activities: activity("email", actor, { note }) } }).exec();
  } catch (err) {
    logger.error("Could not record an email on the lead timeline", { err, leadId: id });
  }
};

const findOrThrow = async (id: string) => {
  const lead = await Lead.findById(id).exec();
  if (!lead) throw ApiError.notFound("Lead");
  return lead;
};

/** Business rule checks for a requested transition (PRD §4.2). Throws CONFLICT/VALIDATION. */
const assertTransition = (lead: ILead, input: ChangeStageInput): void => {
  const { stage: to } = input;
  const from = lead.stage;

  if (to === from) throw ApiError.conflict(`Lead is already in "${to}".`);
  if (to === LEAD_STAGE.COMPLETED) {
    throw ApiError.conflict("A lead is completed only when the client accepts their invitation.");
  }
  const isResume = PAUSED_STAGES.includes(from) && lead.stageBeforePause === to;
  if (!isResume && !LEAD_TRANSITIONS[from].includes(to)) {
    throw ApiError.conflict(`Cannot move a lead from "${from}" to "${to}".`);
  }

  // Resuming a paused lead returns it to a stage whose entry data was already recorded.
  if (isResume) return;

  if (REASON_REQUIRED.includes(to) && !input.reason) {
    throw ApiError.validation(`A reason is required to move a lead to "${to}".`, [
      { field: "body.reason", message: "Reason is required." },
    ]);
  }
  if (to === LEAD_STAGE.CONTACTED && !input.note) {
    throw ApiError.validation("Record the contact attempt (who, how, outcome).", [
      { field: "body.note", message: "Contact details are required." },
    ]);
  }
  if (to === LEAD_STAGE.DEMO && !(input.demo?.scheduledAt ?? lead.demo?.scheduledAt)) {
    throw ApiError.validation("Schedule the demo (date and time) before moving to Demo.", [
      { field: "body.demo.scheduledAt", message: "Demo date is required." },
    ]);
  }
  if (to === LEAD_STAGE.APPROVED && (input.demo?.status ?? lead.demo?.status) !== "completed") {
    throw ApiError.validation("Mark the demo as completed (with its outcome) before approving.", [
      { field: "body.demo.status", message: 'Demo status must be "completed".' },
    ]);
  }
};

const demoUpdate = (demo: ChangeStageInput["demo"]) =>
  Object.fromEntries(Object.entries(demo ?? {}).map(([k, v]) => [`demo.${k}`, v]));

const INVITATION_TTL_DAYS = 14;
const hashToken = (token: string): string => crypto.createHash("sha256").update(token).digest("hex");

/** Creates a fresh one-time invitation (any previous link stops working) and emails it. */
const sendInvitation = async (id: string, actor: Actor): Promise<void> => {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000);
  await Lead.updateOne(
    { _id: id },
    { $set: { invitation: { tokenHash: hashToken(token), sentAt: new Date(), expiresAt } } },
  ).exec();
  const lead = await Lead.findById(id).lean().exec();
  if (lead) await recordEmail(id, actor, await leadNotifications.approved(lead, { token, expiresAt }));
};

const invitationError = (reason: "invalid" | "used" | "expired") =>
  reason === "expired"
    ? new ApiError(
        "INVITATION_EXPIRED",
        "This invitation has expired. Reply to our email and we'll send you a new one.",
      )
    : new ApiError(
        "INVITATION_INVALID",
        reason === "used"
          ? "This invitation has already been accepted. Sign in to your dashboard instead."
          : "This invitation link is not valid. Check that you used the full link from the email.",
      );

/** The approved lead behind a still-valid invitation token. */
const findInvitation = async (token: string) => {
  const lead = await Lead.findOne({ "invitation.tokenHash": hashToken(token.toLowerCase()) }).exec();
  if (!lead) throw invitationError("invalid");
  if (lead.invitation?.acceptedAt || lead.tenantId) throw invitationError("used");
  if (lead.stage !== LEAD_STAGE.APPROVED) throw invitationError("invalid");
  if (!lead.invitation?.expiresAt || lead.invitation.expiresAt.getTime() < Date.now()) {
    throw invitationError("expired");
  }
  return lead;
};

/** "Jane Designs" → "jane-designs", then "jane-designs-2", … until free (tenant slugs are unique). */
const freeTenantSlug = async (name: string): Promise<string> => {
  let base = slugify(name).slice(0, 50).replace(/-+$/, "");
  if (base.length < 3) base = `${base || "my"}-workspace`;
  for (let n = 1; n <= 50; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (!(await tenantService.isSlugTaken(candidate))) return candidate;
  }
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
};

/**
 * Accepted invitation → workspace (PRD FR-020..023). Creates, in order:
 * tenant (status `provisioning`, unique per lead, named after the portfolio),
 * Client Admin with the password the client chose on the invitation page,
 * initial profile, publishable key; then completes the lead and emails a
 * "workspace ready" confirmation (no credentials are ever emailed).
 *
 * Idempotency: `Tenant.approvedLeadId` is unique, so a retry cannot create a
 * second workspace. On any failure, everything created so far is removed
 * (compensation; local MongoDB has no multi-document transactions without a
 * replica set).
 */
const provisionWorkspace = async (lead: ILead & { _id: Types.ObjectId }, password: string, actor: Actor) => {
  const id = String(lead._id);
  if (await userService.exists({ email: lead.email })) {
    throw ApiError.conflict(
      `An account already exists for ${lead.email}. Reply to our email and we'll sort it out.`,
    );
  }

  const created: { tenantId?: string; userId?: string; profile?: boolean } = {};
  try {
    const tenant = await tenantService.create({
      name: lead.portfolioName,
      slug: await freeTenantSlug(lead.portfolioName),
      status: TENANT_STATUS.PROVISIONING,
      onboardingStatus: "in_progress",
      approvedLeadId: lead._id,
    });
    created.tenantId = tenant.id;

    // Chosen by the client on the invitation page (validated against the password policy).
    const user = await userService.create({
      fullName: lead.name,
      email: lead.email,
      password,
      role: ROLES.CLIENT_ADMIN,
      tenantId: new Types.ObjectId(tenant.id),
    });
    created.userId = user._id;
    await tenantService.setPrimaryAdmin(tenant.id, user._id);

    const ctx = { tenantId: tenant.id, source: "session" } as const;
    await profileService.create(ctx, { fullName: lead.name, contactEmail: lead.email });
    created.profile = true;

    await tenantKeyService.issue(tenant.id, { actor });

    await Lead.updateOne(
      { _id: id },
      {
        $set: { stage: LEAD_STAGE.COMPLETED, tenantId: tenant.id, provisionedAt: new Date() },
        $push: {
          activities: activity("provisioned", actor, {
            fromStage: LEAD_STAGE.APPROVED,
            toStage: LEAD_STAGE.COMPLETED,
            note: `Invitation accepted by the client. Workspace "${tenant.slug}" created for ${lead.email}.`,
          }),
        },
      },
    ).exec();
    await emit("lead.invitation_accepted", actor, id, { tenantId: tenant.id });

    // After everything is committed: an email failure must not roll the workspace back.
    const email = await leadNotifications.workspaceReady({
      name: lead.name,
      workspaceName: tenant.name,
      email: lead.email,
    });
    await recordEmail(id, actor, email);

    return { email: lead.email, workspaceName: tenant.name, emailed: email.result.sent };
  } catch (err) {
    logger.error("Provisioning failed; rolling back", { err, leadId: id });
    if (created.tenantId) {
      if (created.profile) {
        await profileService.removeForTenant({ tenantId: created.tenantId, source: "session" });
      }
      if (created.userId) await userService.removeById(created.userId);
      await tenantKeyService.revokeAll(created.tenantId, { actor, reason: "provisioning rolled back" });
      await tenantService.removeUnprovisioned(created.tenantId);
    }
    throw err;
  }
};

export const leadService = {
  /**
   * Public booking request. Creates a `new_request` lead only: never a
   * tenant or user (PRD §4.2). Likely duplicates are flagged, not dropped.
   * Returns null when the honeypot caught a bot (caller responds identically).
   */
  async submit({ website, consent: _consent, ...input }: BookingInput, requestId?: string) {
    if (website) {
      logger.warn("Booking honeypot triggered; request dropped.", { requestId });
      return null;
    }

    const since = new Date(Date.now() - DUPLICATE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const duplicate = await Lead.findOne({ email: input.email, createdAt: { $gte: since } })
      .sort({ createdAt: -1 })
      .select("_id")
      .lean()
      .exec();

    const lead = await Lead.create({
      ...input,
      phone: input.phone || undefined,
      consentVersion: CURRENT_CONSENT_VERSION,
      requestId,
      ...(duplicate && { flags: ["possible_duplicate"], duplicateOfLeadId: duplicate._id }),
      activities: [
        activityEntry("created", {}, { note: "Booking form submitted", toStage: LEAD_STAGE.NEW_REQUEST }),
      ],
    });
    await emit("lead.created", { requestId }, String(lead._id));
    return { _id: String(lead._id) };
  },

  list({ page, limit, sort, q, stage, assignee }: ListLeadsQuery, actor: Actor) {
    const filter: FilterQuery<ILead> = {
      ...(stage && { stage }),
      ...(assignee && { assigneeUserId: assignee === "me" ? actor.userId : assignee }),
      ...searchFilter(q, ["name", "email", "portfolioName"]),
    };
    return repo.findPage({ filter, page, limit, sort: toSort(sort), select: LIST_SELECT });
  },

  /** Kanban: every stage with its total and newest cards. */
  async board(q?: string) {
    const search = searchFilter(q, ["name", "email", "portfolioName"]);
    const columns = await Promise.all(
      LEAD_STAGE_VALUES.map(async (stage) => {
        const filter = { ...search, stage };
        const [items, total] = await Promise.all([
          Lead.find(filter)
            .select(LIST_SELECT)
            .sort({ updatedAt: -1 })
            .limit(BOARD_COLUMN_LIMIT)
            .lean()
            .exec(),
          Lead.countDocuments(filter).exec(),
        ]);
        return { stage, total, items };
      }),
    );
    return columns;
  },

  /**
   * Full lead for the details panel: activities newest first, notes pinned
   * first then newest, each with the display name of who wrote it.
   */
  async get(id: string) {
    let lead = await Lead.findById(id).select("-__v").lean().exec();
    if (!lead) throw ApiError.notFound("Lead");
    if (lead.internalNotes?.trim() && !lead.notes?.length) {
      await convertLegacyNote(id, lead.internalNotes, lead.updatedAt);
      lead = (await Lead.findById(id).select("-__v").lean().exec())!;
    }
    const { internalNotes: _legacy, ...rest } = lead;
    const notes = lead.notes ?? [];
    const names = await userService.namesByIds(
      [...lead.activities.map((a) => a.actorUserId), ...notes.map((n) => n.authorUserId)]
        .filter((v): v is Types.ObjectId => Boolean(v))
        .map(String),
    );
    const nameOf = (userId?: Types.ObjectId) => (userId ? (names[String(userId)] ?? null) : null);
    return {
      ...rest,
      activities: [...lead.activities]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((a) => ({ ...a, actorName: nameOf(a.actorUserId) })),
      notes: [...notes]
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.getTime() - a.createdAt.getTime())
        .map((n) => ({ ...n, authorName: nameOf(n.authorUserId) })),
    };
  },

  async changeStage(id: string, input: ChangeStageInput, actor: Actor) {
    const lead = await findOrThrow(id);
    assertTransition(lead, input);

    const from = lead.stage;
    const to = input.stage;
    const now = new Date();
    const leavingPause = PAUSED_STAGES.includes(from) && !PAUSED_STAGES.includes(to);
    // Leaving on_hold / no_response: the pause's stored data no longer applies.
    // A new reason (e.g. moving to rejected) replaces closedReason instead.
    const $unset = {
      ...(leavingPause && { stageBeforePause: 1 }),
      ...(leavingPause && !input.reason && { closedReason: 1 }),
    };
    const update: UpdateQuery<ILead> = {
      $set: {
        stage: to,
        ...demoUpdate(input.demo),
        ...(to === LEAD_STAGE.CONTACTED && { contactedAt: now }),
        ...(to === LEAD_STAGE.DEMO &&
          !input.demo?.status &&
          !lead.demo?.status && { "demo.status": "scheduled" }),
        ...(to === LEAD_STAGE.APPROVED && {
          approval: {
            approvedAt: now,
            ...(actor.userId && { approvedBy: new Types.ObjectId(actor.userId) }),
          },
        }),
        ...(PAUSED_STAGES.includes(to) && { stageBeforePause: from }),
        ...(input.reason && { closedReason: input.reason }),
      },
      ...(Object.keys($unset).length > 0 && { $unset }),
      $push: {
        activities: activity("stage_change", actor, {
          fromStage: from,
          toStage: to,
          note: input.reason ?? input.note ?? input.demo?.outcome,
        }),
      },
    };
    await Lead.updateOne({ _id: id }, update, { runValidators: true }).exec();
    await emit("lead.stage_changed", actor, id, { from, to });

    const resumed = PAUSED_STAGES.includes(from) && lead.stageBeforePause === to;
    if (!resumed && to === LEAD_STAGE.DEMO) {
      const moved = await Lead.findById(id).lean().exec();
      if (moved) await recordEmail(id, actor, await leadNotifications.demoScheduled(moved));
    }
    // Approval emails the client an invitation; accepting it is what completes the lead.
    if (!resumed && to === LEAD_STAGE.APPROVED) await sendInvitation(id, actor);
    return leadService.get(id);
  },

  async update(id: string, input: UpdateLeadInput, actor: Actor) {
    const lead = await findOrThrow(id);
    const $set: Record<string, unknown> = {
      ...(input.assigneeUserId !== undefined && { assigneeUserId: input.assigneeUserId }),
      ...demoUpdate(input.demo),
    };
    const demoChanged = Boolean(input.demo && Object.keys(input.demo).length);
    const invitationChanged =
      lead.stage === LEAD_STAGE.DEMO &&
      ((input.demo?.scheduledAt !== undefined &&
        input.demo.scheduledAt.getTime() !== lead.demo?.scheduledAt?.getTime()) ||
        (input.demo?.meetingUrl !== undefined && input.demo.meetingUrl !== (lead.demo?.meetingUrl ?? "")));
    await Lead.updateOne(
      { _id: lead._id },
      {
        $set,
        ...(demoChanged && {
          $push: {
            activities: activity("demo_updated", actor, {
              note: input.demo?.outcome ?? "Demo details updated",
            }),
          },
        }),
      },
      { runValidators: true },
    ).exec();
    await emit("lead.updated", actor, id);
    if (invitationChanged) {
      const updated = await Lead.findById(id).lean().exec();
      if (updated) await recordEmail(id, actor, await leadNotifications.demoScheduled(updated, true));
    }
    return leadService.get(id);
  },

  async addActivity(id: string, input: AddActivityInput, actor: Actor) {
    await findOrThrow(id);
    await Lead.updateOne(
      { _id: id },
      { $push: { activities: activity(input.type, actor, { note: input.note }) } },
    ).exec();
    await emit("lead.activity_added", actor, id, { type: input.type });
    return leadService.get(id);
  },

  async addNote(id: string, { body }: AddNoteInput, actor: Actor) {
    await findOrThrow(id);
    const note: ILeadNote = {
      body,
      pinned: false,
      createdAt: new Date(),
      ...(actor.userId && { authorUserId: new Types.ObjectId(actor.userId) }),
    };
    // Atomic cap: matches only while the array has fewer than MAX_LEAD_NOTES notes.
    const res = await Lead.updateOne(
      { _id: id, [`notes.${MAX_LEAD_NOTES - 1}`]: { $exists: false } },
      { $push: { notes: note } },
      { runValidators: true },
    ).exec();
    if (!res.matchedCount) {
      throw ApiError.conflict(
        `This lead already has ${MAX_LEAD_NOTES} notes. Delete or edit an older note instead.`,
      );
    }
    await emit("lead.note_added", actor, id);
    return leadService.get(id);
  },

  async updateNote(id: string, noteId: string, input: UpdateNoteInput, actor: Actor) {
    const $set: Record<string, unknown> = {
      ...(input.body !== undefined && { "notes.$.body": input.body, "notes.$.editedAt": new Date() }),
      ...(input.pinned !== undefined && { "notes.$.pinned": input.pinned }),
    };
    const res = await Lead.updateOne(
      { _id: id, "notes._id": noteId },
      { $set },
      { runValidators: true },
    ).exec();
    if (!res.matchedCount) throw ApiError.notFound("Note");
    await emit("lead.note_updated", actor, id, { noteId });
    return leadService.get(id);
  },

  async deleteNote(id: string, noteId: string, actor: Actor) {
    const res = await Lead.updateOne(
      { _id: id, "notes._id": noteId },
      { $pull: { notes: { _id: noteId } } },
    ).exec();
    if (!res.matchedCount) throw ApiError.notFound("Note");
    await emit("lead.note_deleted", actor, id, { noteId });
    return leadService.get(id);
  },

  /** Admin: a new invitation link for an approved lead (the previous link stops working). */
  async resendInvitation(id: string, actor: Actor) {
    const lead = await findOrThrow(id);
    if (lead.stage !== LEAD_STAGE.APPROVED || lead.tenantId) {
      throw ApiError.conflict("Invitations can only be sent to approved leads without a workspace.");
    }
    await sendInvitation(id, actor);
    await emit("lead.invitation_resent", actor, id);
    return leadService.get(id);
  },

  /** Public: what the invitation page shows before the client accepts. */
  async getInvitation(token: string) {
    const lead = await findInvitation(token);
    return {
      name: lead.name,
      email: lead.email,
      portfolioName: lead.portfolioName,
      expiresAt: lead.invitation!.expiresAt!,
    };
  },

  /**
   * Public: the client accepts their invitation. This is the ONLY way a lead
   * becomes `completed`: it creates the workspace with the password the
   * client chose and emails a confirmation. Claimed atomically first, so a double click or two tabs cannot
   * provision twice; the claim is released if provisioning fails.
   */
  async acceptInvitation(token: string, password: string, actor: Actor) {
    const lead = await findInvitation(token);
    const claim = await Lead.updateOne(
      { _id: lead._id, stage: LEAD_STAGE.APPROVED, "invitation.acceptedAt": { $exists: false } },
      { $set: { "invitation.acceptedAt": new Date() } },
    ).exec();
    if (!claim.modifiedCount) throw invitationError("used");

    try {
      return await provisionWorkspace(lead, password, actor);
    } catch (err) {
      await Lead.updateOne({ _id: lead._id }, { $unset: { "invitation.acceptedAt": 1 } }).exec();
      throw err;
    }
  },

  /** Counts per stage + upcoming demos, for the platform dashboard. */
  async summary() {
    const [byStage, upcomingDemos, recent] = await Promise.all([
      Lead.aggregate<{ _id: LeadStage; count: number }>([
        { $group: { _id: "$stage", count: { $sum: 1 } } },
      ]).exec(),
      Lead.find({
        "demo.scheduledAt": { $gte: new Date() },
        "demo.status": "scheduled",
        stage: { $in: OPEN_STAGES },
      })
        .select("name portfolioName demo stage")
        .sort({ "demo.scheduledAt": 1 })
        .limit(5)
        .lean()
        .exec(),
      Lead.find()
        .select("name portfolioName stage createdAt flags")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean()
        .exec(),
    ]);
    const counts = Object.fromEntries(LEAD_STAGE_VALUES.map((s) => [s, 0])) as Record<LeadStage, number>;
    for (const row of byStage) counts[row._id] = row.count;
    return { counts, upcomingDemos, recent };
  },
};
