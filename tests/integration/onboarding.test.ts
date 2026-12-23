/**
 * Booking → lead lifecycle → client invitation → provisioning → tenant management (PRD §4, FR-001..028).
 */
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { Lead } from "@/modules/leads/lead.model";
import { Tenant } from "@/modules/tenants/tenant.model";
import { User } from "@/modules/users/user.model";
import { mailer } from "@/shared/infra/mailer";

import {
  API,
  app,
  clearDb,
  loginAs,
  makeSuperAdmin,
  makeTenant,
  startDb,
  stopDb,
} from "../support/factories";

type Agent = Awaited<ReturnType<typeof loginAs>>;

const booking = {
  name: "Jane Prospect",
  email: "jane@prospect.test",
  portfolioName: "Jane Designs",
  profession: "Designer",
  message: "I need a portfolio.",
  consent: true,
};

let ops: Agent;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  ops = await makeSuperAdmin();
});

const submit = (body: Record<string, unknown> = booking) =>
  request(app).post(`${API}/public/demo-requests`).set("Origin", "https://anywhere.example").send(body);

const createLead = async (): Promise<string> => {
  await submit();
  const lead = await Lead.findOne({ email: booking.email }).sort({ createdAt: -1 }).lean();
  return String(lead!._id);
};

const move = (id: string, body: Record<string, unknown>) =>
  ops.patch(`${API}/admin/leads/${id}/stage`).send(body);

/** Walks a fresh lead to `approved` through every required step. */
const approvedLead = async (): Promise<string> => {
  const id = await createLead();
  expect((await move(id, { stage: "contacted", note: "Called, interested" })).status).toBe(200);
  expect((await move(id, { stage: "demo", demo: { scheduledAt: "2030-01-01T10:00:00Z" } })).status).toBe(200);
  const approved = await move(id, { stage: "approved", demo: { status: "completed", outcome: "Loved it" } });
  expect(approved.status).toBe(200);
  return id;
};

describe("public booking form", () => {
  it("creates a new_request lead from any origin, without a portfolio key", async () => {
    const res = await submit();
    expect(res.status).toBe(201);
    const lead = await Lead.findOne({ email: booking.email }).lean();
    expect(lead?.stage).toBe("new_request");
    expect(lead?.consentVersion).toBeTruthy();
    expect(lead?.activities[0]?.type).toBe("created");
    // A booking never creates a tenant or user (PRD §4.2).
    expect(await Tenant.countDocuments()).toBe(0);
    expect(await User.countDocuments({ email: booking.email })).toBe(0);
  });

  it("requires consent and validates input", async () => {
    const res = await submit({ ...booking, consent: false, email: "nope" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
    expect(res.body.errors.map((e: { field: string }) => e.field)).toEqual(
      expect.arrayContaining(["body.email", "body.consent"]),
    );
  });

  it("rejects a preferred demo time in the past", async () => {
    const res = await submit({ ...booking, preferredDemoAt: "2020-01-01T10:00:00.000Z" });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toBe("body.preferredDemoAt");
    const ok = await submit({ ...booking, preferredDemoAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect(ok.status).toBe(201);
  });

  it("flags likely duplicates instead of dropping them", async () => {
    await submit();
    await submit();
    const leads = await Lead.find({ email: booking.email }).sort({ createdAt: 1 }).lean();
    expect(leads).toHaveLength(2);
    expect(leads[1]?.flags).toContain("possible_duplicate");
  });

  it("silently drops honeypot submissions with an identical response", async () => {
    const res = await submit({ ...booking, website: "http://spam" });
    expect(res.status).toBe(201);
    expect(await Lead.countDocuments()).toBe(0);
  });
});

describe("admin access control", () => {
  it("Client Admins and anonymous callers cannot reach /admin", async () => {
    const tenant = await makeTenant("Alpha");
    const client = await loginAs(tenant.email);
    expect((await client.get(`${API}/admin/leads`)).status).toBe(403);
    expect((await client.get(`${API}/admin/dashboard`)).status).toBe(403);
    expect((await request(app).get(`${API}/admin/leads`)).status).toBe(401);
  });
});

describe("lead lifecycle", () => {
  it("enforces required data for each stage", async () => {
    const id = await createLead();
    expect((await move(id, { stage: "contacted" })).body.code).toBe("VALIDATION_FAILED"); // note required
    expect((await move(id, { stage: "contacted", note: "Emailed" })).status).toBe(200);
    expect((await move(id, { stage: "demo" })).body.code).toBe("VALIDATION_FAILED"); // schedule required
    expect((await move(id, { stage: "demo", demo: { scheduledAt: "2030-01-01T10:00:00Z" } })).status).toBe(
      200,
    );
    expect((await move(id, { stage: "approved" })).body.code).toBe("VALIDATION_FAILED"); // demo not completed
    expect((await move(id, { stage: "approved", demo: { status: "completed" } })).status).toBe(200);

    const lead = await Lead.findById(id).lean();
    expect(lead?.approval?.approvedAt).toBeTruthy();
    expect(lead?.activities.filter((a) => a.type === "stage_change")).toHaveLength(3);
  });

  it("rejects invalid transitions with CONFLICT", async () => {
    const id = await createLead();
    const skip = await move(id, { stage: "approved", demo: { status: "completed" } });
    expect(skip.status).toBe(409);
    const complete = await move(id, { stage: "completed" });
    expect(complete.status).toBe(409); // only the client accepting the invitation completes a lead
  });

  it("pauses with a reason and resumes to the previous stage", async () => {
    const id = await createLead();
    await move(id, { stage: "contacted", note: "Called" });
    expect((await move(id, { stage: "on_hold" })).body.code).toBe("VALIDATION_FAILED");
    expect((await move(id, { stage: "on_hold", reason: "Client travelling" })).status).toBe(200);
    expect((await move(id, { stage: "demo", demo: { scheduledAt: "2030-01-01" } })).status).toBe(409);
    expect((await move(id, { stage: "contacted" })).status).toBe(200); // resume
  });

  it("clears the pause reason when the lead resumes", async () => {
    const id = await createLead();
    await move(id, { stage: "contacted", note: "Called" });
    await move(id, { stage: "no_response", reason: "No answer twice" });
    expect((await Lead.findById(id).lean())?.closedReason).toBe("No answer twice");
    const resumed = await move(id, { stage: "contacted" });
    expect(resumed.status).toBe(200);
    expect(resumed.body.data.closedReason).toBeUndefined();
    expect(resumed.body.data.stageBeforePause).toBeUndefined();

    // A paused lead closed with a new reason keeps that reason.
    await move(id, { stage: "on_hold", reason: "Travelling" });
    const rejected = await move(id, { stage: "rejected", reason: "Went elsewhere" });
    expect(rejected.body.data.closedReason).toBe("Went elsewhere");
  });

  it("serves a board grouped by stage and a filtered table", async () => {
    const a = await createLead();
    await submit({ ...booking, email: "other@prospect.test", name: "Other" });
    await move(a, { stage: "contacted", note: "Called" });

    const board = await ops.get(`${API}/admin/leads/board`);
    const column = (stage: string) => board.body.data.find((c: { stage: string }) => c.stage === stage);
    expect(column("new_request").total).toBe(1);
    expect(column("contacted").total).toBe(1);

    const table = await ops.get(`${API}/admin/leads?stage=contacted`);
    expect(table.body.meta.total).toBe(1);
    expect(table.body.data[0].activities).toBeUndefined(); // list projection stays light
  });
});

describe("client invitation (the only way to complete a lead)", () => {
  /** The token from the latest approval email (the mailer is mocked in tests/setup.ts). */
  const inviteToken = (): string => {
    const texts = vi.mocked(mailer.send).mock.calls.map(([m]) => m.text);
    const match = [...texts]
      .reverse()
      .join("\n")
      .match(/\/invite\/([a-f0-9]{64})/);
    if (!match) throw new Error("no invitation email sent");
    return match[1]!;
  };
  const CHOSEN_PASSWORD = "Chosen-Passw0rd";
  const invitation = (token: string) => request(app).get(`${API}/public/invitations/${token}`);
  const accept = (token: string, body: Record<string, unknown> = { password: CHOSEN_PASSWORD }) =>
    request(app).post(`${API}/public/invitations/${token}/accept`).send(body);

  it("approval emails an invitation; accepting it creates the workspace and completes the lead", async () => {
    const id = await approvedLead();
    const token = inviteToken();

    const view = await invitation(token);
    expect(view.status).toBe(200);
    expect(view.body.data).toMatchObject({ email: booking.email, portfolioName: booking.portfolioName });
    expect(view.headers["cache-control"]).toMatch(/no-store/);

    const res = await accept(token);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ email: booking.email, emailed: true });
    expect(JSON.stringify(res.body)).not.toMatch(/Tmp-|pk_/); // secrets only go by email

    const lead = await Lead.findById(id).lean();
    expect(lead?.stage).toBe("completed");
    const tenant = await Tenant.findOne({ approvedLeadId: id }).lean();
    expect(tenant).toMatchObject({ name: "Jane Designs", slug: "jane-designs", status: "provisioning" });

    // The client signs in with the password they chose and lands in their workspace.
    const client = await loginAs(booking.email, CHOSEN_PASSWORD);
    expect((await client.get(`${API}/auth/me`)).body.data.tenant.slug).toBe("jane-designs");
    expect((await client.get(`${API}/client/portfolio/profile`)).body.data.fullName).toBe(booking.name);

    // One-time: a second accept (or view) is refused and nothing is duplicated.
    expect((await accept(token)).body.code).toBe("INVITATION_INVALID");
    expect((await invitation(token)).status).toBe(404);
    expect(await Tenant.countDocuments()).toBe(1);
  });

  it("requires a password that meets the policy; a refused attempt does not use up the invitation", async () => {
    await approvedLead();
    const token = inviteToken();
    for (const bad of [
      {},
      { password: "" },
      ...["short1A", "alllowercase1", "NoDigitsHere"].map((p) => ({ password: p })),
    ]) {
      const res = await accept(token, bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(res.body.errors[0].field).toBe("body.password");
    }
    expect(await Tenant.countDocuments()).toBe(0);
    expect((await accept(token)).status).toBe(201);
    // No credentials were emailed.
    const texts = vi.mocked(mailer.send).mock.calls.map(([m]) => m.text);
    expect(texts.join("\n")).not.toMatch(/Temporary password|Chosen-Passw0rd/);
  });

  it("admins cannot complete or provision a lead themselves", async () => {
    const id = await approvedLead();
    expect((await move(id, { stage: "completed" })).status).toBe(409);
    expect((await ops.post(`${API}/admin/leads/${id}/provision`).send({})).status).toBe(404);
    expect((await Lead.findById(id).lean())?.stage).toBe("approved");
  });

  it("rejects unknown, expired, superseded and no-longer-approved invitations", async () => {
    expect((await invitation("a".repeat(64))).body.code).toBe("INVITATION_INVALID");
    expect((await invitation("not-a-token")).status).toBe(400);

    const id = await approvedLead();
    const first = inviteToken();
    await Lead.updateOne({ _id: id }, { $set: { "invitation.expiresAt": new Date(Date.now() - 1000) } });
    const expired = await accept(first);
    expect(expired.status).toBe(410);
    expect(expired.body.code).toBe("INVITATION_EXPIRED");

    // Resending issues a new link; the old one stops working.
    expect((await ops.post(`${API}/admin/leads/${id}/invitation`)).status).toBe(200);
    const second = inviteToken();
    expect(second).not.toBe(first);
    expect((await invitation(first)).body.code).toBe("INVITATION_INVALID");
    expect((await invitation(second)).status).toBe(200);

    // A lead put on hold cannot be accepted until it is approved again.
    await move(id, { stage: "on_hold", reason: "Budget review" });
    expect((await accept(second)).body.code).toBe("INVITATION_INVALID");
    expect(await Tenant.countDocuments()).toBe(0);
  });

  it("resend works only for approved leads", async () => {
    const id = await createLead();
    expect((await ops.post(`${API}/admin/leads/${id}/invitation`)).status).toBe(409);
  });

  it("picks a free workspace slug and rolls back if the email already has an account", async () => {
    await Tenant.create({ name: "Taken", slug: "jane-designs", status: "active" });
    await approvedLead();
    const res = await accept(inviteToken());
    expect(res.status).toBe(201);
    expect(await Tenant.exists({ slug: "jane-designs-2" })).not.toBeNull();

    await clearDb();
    ops = await makeSuperAdmin();
    const id = await approvedLead();
    const token = inviteToken();
    await User.create({
      fullName: "Taken",
      email: booking.email,
      password: "Str0ngPassw0rd!",
      role: "super_admin",
    });
    const clash = await accept(token);
    expect(clash.status).toBe(409);
    expect(await Tenant.countDocuments()).toBe(0);
    // The claim is released, so it can be retried once the account issue is fixed.
    expect((await Lead.findById(id).lean())?.invitation?.acceptedAt).toBeUndefined();
  });
});

describe("tenant administration", () => {
  it("lists tenants, activates, and suspends with a reason", async () => {
    const t = await makeTenant("Alpha", { status: "provisioning" });
    const list = await ops.get(`${API}/admin/tenants?status=provisioning`);
    expect(list.body.meta.total).toBe(1);

    const activate = await ops.patch(`${API}/admin/tenants/${t.tenantId}/status`).send({ status: "active" });
    expect(activate.status).toBe(200);
    expect(activate.body.data.status).toBe("active");

    expect(
      (await ops.patch(`${API}/admin/tenants/${t.tenantId}/status`).send({ status: "suspended" })).status,
    ).toBe(400);
    const suspend = await ops
      .patch(`${API}/admin/tenants/${t.tenantId}/status`)
      .send({ status: "suspended", reason: "Unpaid", publicAccessEnabled: false });
    expect(suspend.body.data.status).toBe("suspended");

    // Suspended + hidden: the public key no longer serves the portfolio.
    const pub = await request(app).get(`${API}/public/portfolio/projects`).set("X-Portfolio-Key", t.key);
    expect(pub.status).toBe(404);

    expect(
      (await ops.patch(`${API}/admin/tenants/${t.tenantId}/status`).send({ status: "provisioning" })).status,
    ).toBe(409);
  });

  it("archiving requires a reason and revokes every key", async () => {
    const t = await makeTenant("Alpha");
    const statusUrl = `${API}/admin/tenants/${t.tenantId}/status`;
    await ops.patch(statusUrl).send({ status: "offboarding", reason: "Contract ended" });

    for (const body of [{ status: "archived" }, { status: "archived", reason: "  x " }]) {
      const res = await ops.patch(statusUrl).send(body);
      expect(res.status).toBe(400);
      expect(res.body.errors[0].field).toBe("body.reason");
    }
    expect((await Tenant.findById(t.tenantId).lean())?.status).toBe("offboarding");

    const archived = await ops.patch(statusUrl).send({ status: "archived", reason: "Data exported" });
    expect(archived.status).toBe(200);
    expect(archived.body.data.keys.every((k: { status: string }) => k.status === "revoked")).toBe(true);
  });

  it("refuses to rotate keys of a tenant that does not exist", async () => {
    const res = await ops
      .post(`${API}/admin/tenants/507f1f77bcf86cd799439011/keys/rotate`)
      .send({ reason: "Leaked" });
    expect(res.status).toBe(404);
  });

  it("rotates a tenant key and returns the new token once", async () => {
    const t = await makeTenant("Alpha");
    const res = await ops.post(`${API}/admin/tenants/${t.tenantId}/keys/rotate`).send({ reason: "Leaked" });
    expect(res.status).toBe(201);
    expect(res.body.data.token).toMatch(/^pk_/);
    // The old key keeps working during the grace window.
    const pub = await request(app).get(`${API}/public/portfolio/projects`).set("X-Portfolio-Key", t.key);
    expect(pub.status).toBe(200);
  });

  it("dashboard aggregates leads and tenants", async () => {
    await createLead();
    await makeTenant("Alpha");
    const res = await ops.get(`${API}/admin/dashboard`);
    expect(res.body.data.leads.counts.new_request).toBe(1);
    expect(res.body.data.tenants.active).toBe(1);
  });
});

describe("lead notes", () => {
  it("adds several notes with author names, pins, edits and deletes them", async () => {
    const id = await createLead();
    const notes = `${API}/admin/leads/${id}/notes`;
    expect((await ops.post(notes).send({ body: "First call went well" })).status).toBe(201);
    const second = await ops.post(notes).send({ body: "Wants a dark theme" });
    expect(second.body.data.notes).toHaveLength(2);
    expect(second.body.data.notes[0]).toMatchObject({ body: "Wants a dark theme", authorName: "Ops" });

    const firstId = second.body.data.notes[1]._id as string;
    const pinned = await ops.patch(`${notes}/${firstId}`).send({ pinned: true });
    expect(pinned.body.data.notes[0]._id).toBe(firstId); // pinned first

    const edited = await ops.patch(`${notes}/${firstId}`).send({ body: "First call went very well" });
    expect(edited.body.data.notes[0]).toMatchObject({ body: "First call went very well", pinned: true });
    expect(edited.body.data.notes[0].editedAt).toBeTruthy();

    const deleted = await ops.delete(`${notes}/${firstId}`);
    expect(deleted.body.data.notes).toHaveLength(1);
    expect((await ops.delete(`${notes}/${firstId}`)).status).toBe(404);
  });

  it("validates input and hides notes from list projections", async () => {
    const id = await createLead();
    expect((await ops.post(`${API}/admin/leads/${id}/notes`).send({ body: " " })).status).toBe(400);
    await ops.post(`${API}/admin/leads/${id}/notes`).send({ body: "Private" });
    const table = await ops.get(`${API}/admin/leads`);
    expect(table.body.data[0].notes).toBeUndefined();
  });

  it("converts a legacy single internalNotes text into the first note", async () => {
    const id = await createLead();
    await Lead.updateOne({ _id: id }, { $set: { internalNotes: "Old note" } });
    const res = await ops.get(`${API}/admin/leads/${id}`);
    expect(res.body.data.notes).toHaveLength(1);
    expect(res.body.data.notes[0].body).toBe("Old note");
    expect(res.body.data.internalNotes).toBeUndefined();
    expect((await Lead.findById(id).lean())?.internalNotes).toBeUndefined();
  });

  it("activities carry the actor's name", async () => {
    const id = await createLead();
    const res = await ops
      .post(`${API}/admin/leads/${id}/activities`)
      .send({ type: "call", note: "Left voicemail" });
    expect(res.body.data.activities[0]).toMatchObject({ type: "call", actorName: "Ops" });
  });
});
