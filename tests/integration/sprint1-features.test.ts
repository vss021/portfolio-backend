/**
 * Sprint 1 product features (docs/product-discovery/sprint-1-contracts.md):
 * audit read APIs (C3), content reordering (C4), key rotation keeps origins
 * (C6), contact-form setting (C7), message read state as a write, audit
 * coverage of content and lead activity, and growth caps on leads and keys.
 */
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AuditEvent } from "@/modules/audit";
import { Lead } from "@/modules/leads/lead.model";
import { MAX_LEAD_ACTIVITIES, MAX_LEAD_NOTES } from "@/modules/leads/lead.service";
import { Skill } from "@/modules/portfolio/skills/skill.model";
import { KEY_HISTORY_LIMIT, tenantKeyService } from "@/modules/tenants";

import {
  API,
  app,
  clearDb,
  loginAs,
  makeSuperAdmin,
  makeTenant,
  startDb,
  stopDb,
  type TenantFixture,
} from "../support/factories";

type Agent = Awaited<ReturnType<typeof loginAs>>;

let A: TenantFixture;
let agentA: Agent;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  A = await makeTenant("Alpha");
  agentA = await loginAs(A.email);
});

const keyIdOf = (token: string) => token.split("_")[1]!;
const pub = (path: string, key = A.key) =>
  request(app).get(`${API}/public/portfolio${path}`).set("X-Portfolio-Key", key);
const actionsOf = async (tenantId: string) =>
  (await AuditEvent.find({ tenantId }).sort({ createdAt: 1, _id: 1 }).lean()).map((e) => e.action);

/** Three published skills for tenant A, created oldest → newest. */
const threeSkills = async (): Promise<string[]> => {
  const ids: string[] = [];
  for (const title of ["One", "Two", "Three"]) {
    const doc = await Skill.create({
      tenantId: A.tenantId,
      title,
      proficiency: 10,
      status: "published",
      svg: { public_id: `tenants/${A.tenantId}/skills/${title}`, url: "https://cdn.test/s.svg" },
    });
    ids.push(String(doc._id));
  }
  return ids;
};

describe("C4 content reordering", () => {
  it("sets sortOrder from the id order; public lists follow it", async () => {
    const [one, two, three] = await threeSkills();
    const desired = [three!, A.ids.skill, one!, two!];
    const res = await agentA.put(`${API}/client/skills/order`).send({ ids: desired });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ updated: 4 });

    const publicList = await pub("/skills");
    expect(publicList.body.data.map((s: { _id: string }) => s._id)).toEqual(desired);
    const dashboard = await agentA.get(`${API}/client/skills?sort=sortOrder`);
    expect(dashboard.body.data.map((s: { _id: string }) => s._id)).toEqual(desired);
    expect(await actionsOf(A.tenantId)).toContain("content.reordered");
  });

  it("breaks sortOrder ties newest first", async () => {
    const [one, two, three] = await threeSkills();
    const publicList = await pub("/skills");
    // All sortOrder 0: newest first (fixture skill was created before these three).
    expect(publicList.body.data.map((s: { _id: string }) => s._id)).toEqual([three, two, one, A.ids.skill]);
  });

  it("validates the body", async () => {
    const url = `${API}/client/skills/order`;
    expect((await agentA.put(url).send({ ids: [] })).status).toBe(400);
    expect((await agentA.put(url).send({ ids: ["nope"] })).status).toBe(400);
    expect((await agentA.put(url).send({ ids: [A.ids.skill, A.ids.skill] })).status).toBe(400);
    expect((await agentA.put(url).send({ ids: [A.ids.skill], extra: 1 })).status).toBe(400);
  });

  it("an unknown id changes nothing (404)", async () => {
    const [one] = await threeSkills();
    const res = await agentA
      .put(`${API}/client/skills/order`)
      .send({ ids: [one, "507f1f77bcf86cd799439011"] });
    expect(res.status).toBe(404);
    expect((await Skill.findOne({ _id: one, tenantId: A.tenantId }).lean())?.sortOrder).toBe(0);
  });

  it("is a write: refused for a read-only workspace", async () => {
    const S = await makeTenant("Susp", { status: "suspended" });
    const res = await (
      await loginAs(S.email)
    )
      .put(`${API}/client/projects/order`)
      .send({ ids: [S.ids.project] });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("TENANT_READ_ONLY");
  });
});

describe("C6 key rotation keeps allowed origins", () => {
  it("client rotation copies the origins to the new key", async () => {
    await agentA
      .patch(`${API}/client/tenant-key/${keyIdOf(A.key)}/origins`)
      .send({ allowedOrigins: ["https://alpha.example"] });
    const rotated = await agentA.post(`${API}/client/tenant-key/rotate`).send({});
    const keys = (await agentA.get(`${API}/client/tenant-key`)).body.data as {
      keyId: string;
      allowedOrigins: string[];
    }[];
    const active = keys.find((k) => k.keyId === keyIdOf(rotated.body.data.token));
    expect(active?.allowedOrigins).toEqual(["https://alpha.example"]);

    // And it is enforced for the new key.
    const blocked = await pub("/profile", rotated.body.data.token).set("Origin", "https://evil.example");
    expect(blocked.status).toBe(403);
  });

  it("admin rotation copies the origins too", async () => {
    await tenantKeyService.updateOrigins(A.tenantId, keyIdOf(A.key), ["https://alpha.example"]);
    const ops = await makeSuperAdmin();
    const res = await ops.post(`${API}/admin/tenants/${A.tenantId}/keys/rotate`).send({ reason: "Leaked" });
    expect(res.status).toBe(201);
    const detail = await ops.get(`${API}/admin/tenants/${A.tenantId}`);
    const active = detail.body.data.keys.find((k: { status: string }) => k.status === "active");
    expect(active.allowedOrigins).toEqual(["https://alpha.example"]);
  });

  it(`key history is bounded to the newest ${KEY_HISTORY_LIMIT}`, async () => {
    for (let i = 0; i < KEY_HISTORY_LIMIT + 2; i++) await tenantKeyService.rotate(A.tenantId);
    const keys = (await agentA.get(`${API}/client/tenant-key`)).body.data as { status: string }[];
    expect(keys).toHaveLength(KEY_HISTORY_LIMIT);
    expect(keys[0]!.status).toBe("active");
  });
});

describe("C7 contact form setting", () => {
  it("toggles the form, is exposed on the public profile and enforced on submit", async () => {
    expect((await pub("/profile")).body.data.contactFormEnabled).toBe(true);

    const off = await agentA.patch(`${API}/client/tenant/settings`).send({ contactFormEnabled: false });
    expect(off.status).toBe(200);
    expect(off.body.data.settings.contactFormEnabled).toBe(false);
    expect((await agentA.get(`${API}/client/tenant`)).body.data.settings.contactFormEnabled).toBe(false);
    expect((await pub("/profile")).body.data.contactFormEnabled).toBe(false);

    const send = await request(app)
      .post(`${API}/public/contact-messages`)
      .set("X-Portfolio-Key", A.key)
      .send({ senderName: "Visitor", subject: "Hi Alpha", message: "Hello there, Alpha" });
    expect(send.status).toBe(403);
    expect(await actionsOf(A.tenantId)).toContain("tenant.settings_updated");
  });

  it("is strict and a write", async () => {
    const url = `${API}/client/tenant/settings`;
    expect((await agentA.patch(url).send({ contactFormEnabled: "yes" })).status).toBe(400);
    expect((await agentA.patch(url).send({ contactFormEnabled: true, status: "active" })).status).toBe(400);
    const S = await makeTenant("Susp", { status: "suspended" });
    expect((await (await loginAs(S.email)).patch(url).send({ contactFormEnabled: false })).status).toBe(403);
  });
});

describe("messages", () => {
  it("marking read is a write (refused when read-only) and is audited", async () => {
    const ok = await agentA.patch(`${API}/client/messages/${A.ids.message}/read`).send({ isRead: true });
    expect(ok.status).toBe(200);
    expect(await actionsOf(A.tenantId)).toContain("message.marked_read");

    const S = await makeTenant("Susp", { status: "suspended" });
    const res = await (
      await loginAs(S.email)
    )
      .patch(`${API}/client/messages/${S.ids.message}/read`)
      .send({ isRead: true });
    expect(res.status).toBe(403);
  });
});

describe("content audit coverage", () => {
  it("records create, update and publish separately, without payloads", async () => {
    const created = await agentA
      .post(`${API}/client/timelines`)
      .send({ title: "Job", description: "Did things", from: "2020" });
    const id = created.body.data._id as string;
    await agentA.patch(`${API}/client/timelines/${id}`).send({ title: "Better job" });
    await agentA.patch(`${API}/client/timelines/${id}`).send({ status: "published" });

    const events = await AuditEvent.find({ tenantId: A.tenantId, targetId: id }).sort({ _id: 1 }).lean();
    expect(events.map((e) => e.action)).toEqual(["content.created", "content.updated", "content.published"]);
    expect(events[0]!.metadata).toEqual({ resource: "Timeline" });
    expect(JSON.stringify(events)).not.toContain("Did things");
  });
});

describe("C3 audit read APIs", () => {
  it("platform: newest first, with actor and tenant resolved, and filters", async () => {
    await agentA.patch(`${API}/client/portfolio/profile`).send({ headline: "x" });
    const B = await makeTenant("Bravo");
    await (await loginAs(B.email)).patch(`${API}/client/portfolio/profile`).send({ headline: "y" });
    const ops = await makeSuperAdmin();

    const all = await ops.get(`${API}/admin/audit-events?limit=100`);
    expect(all.status).toBe(200);
    expect(all.body.meta).toMatchObject({ page: 1, limit: 100 });
    const times = (all.body.data as { createdAt: string }[]).map((e) => Date.parse(e.createdAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    const profileA = (all.body.data as Record<string, unknown>[]).find(
      (e) => e.action === "portfolio_profile.updated" && (e.tenant as { slug: string }).slug === "alpha",
    )!;
    expect(profileA.actor).toEqual({ id: expect.any(String), name: "Alpha Admin", email: A.email });
    expect(profileA.tenant).toEqual({ id: A.tenantId, name: "Alpha", slug: "alpha" });

    const onlyB = await ops.get(`${API}/admin/audit-events?tenantId=${B.tenantId}`);
    expect(onlyB.body.data.length).toBeGreaterThan(0);
    expect(onlyB.body.data.every((e: { tenant: { id: string } }) => e.tenant.id === B.tenantId)).toBe(true);

    const prefix = await ops.get(`${API}/admin/audit-events?action=portfolio_profile.`);
    expect(prefix.body.meta.total).toBe(2);
    const exact = await ops.get(`${API}/admin/audit-events?action=portfolio_profile`);
    expect(exact.body.meta.total).toBe(0);

    const failures = await ops.get(`${API}/admin/audit-events?outcome=failure`);
    expect(failures.body.meta.total).toBe(0);

    const future = await ops.get(`${API}/admin/audit-events?from=2999-01-01`);
    expect(future.body.meta.total).toBe(0);
    expect((await ops.get(`${API}/admin/audit-events?from=2030-01-02&to=2030-01-01`)).status).toBe(400);
    expect((await ops.get(`${API}/admin/audit-events?action=$where`)).status).toBe(400);
    expect((await ops.get(`${API}/admin/audit-events?limit=101`)).status).toBe(400);
  });

  it("tenant: own events only, no platform actions, internal metadata stripped", async () => {
    await AuditEvent.create([
      { action: "lead.invitation_accepted", actorType: "system", tenantId: A.tenantId },
      {
        action: "content.updated",
        actorType: "user",
        tenantId: A.tenantId,
        metadata: { resource: "Skill", ip: "1.2.3.4", userAgent: "x", requestId: "r" },
        requestId: "req-1",
      },
    ]);
    const res = await agentA.get(`${API}/client/audit-events?limit=100`);
    expect(res.status).toBe(200);
    const actions = (res.body.data as { action: string }[]).map((e) => e.action);
    expect(actions).not.toContain("lead.invitation_accepted");
    const updated = (res.body.data as Record<string, unknown>[]).find((e) => e.action === "content.updated")!;
    expect(updated.metadata).toEqual({ resource: "Skill" });
    expect(updated.requestId).toBeUndefined();
    expect(updated.tenant).toBeUndefined();

    // An action filter cannot re-include platform-only actions.
    const lead = await agentA.get(`${API}/client/audit-events?action=lead.`);
    expect(lead.body.meta.total).toBe(0);
    const login = await agentA.get(`${API}/client/audit-events?action=auth.login`);
    expect(login.body.data[0]).toMatchObject({ action: "auth.login", actor: { email: A.email } });
  });

  it("requires a session", async () => {
    expect((await request(app).get(`${API}/admin/audit-events`)).status).toBe(401);
    expect((await request(app).get(`${API}/client/audit-events`)).status).toBe(401);
  });
});

describe("lead growth caps and activity audit", () => {
  const newLead = async () => {
    await request(app)
      .post(`${API}/public/demo-requests`)
      .send({ name: "Jane", email: "jane@prospect.test", portfolioName: "Jane Designs", consent: true });
    return String((await Lead.findOne({ email: "jane@prospect.test" }).lean())!._id);
  };

  it(`refuses a note beyond ${MAX_LEAD_NOTES}`, async () => {
    const ops = await makeSuperAdmin();
    const id = await newLead();
    const notes = Array.from({ length: MAX_LEAD_NOTES }, (_, i) => ({
      body: `n${i}`,
      createdAt: new Date(),
    }));
    await Lead.updateOne({ _id: id }, { $set: { notes } });
    const res = await ops.post(`${API}/admin/leads/${id}/notes`).send({ body: "One too many" });
    expect(res.status).toBe(409);
    expect((await Lead.findById(id).lean())?.notes).toHaveLength(MAX_LEAD_NOTES);
  });

  it(`keeps the newest ${MAX_LEAD_ACTIVITIES} activities and audits manual ones`, async () => {
    const ops = await makeSuperAdmin();
    const id = await newLead();
    const old = Array.from({ length: MAX_LEAD_ACTIVITIES }, () => ({
      type: "note",
      note: "old",
      createdAt: new Date(0),
    }));
    await Lead.updateOne({ _id: id }, { $set: { activities: old } });
    const res = await ops.post(`${API}/admin/leads/${id}/activities`).send({ type: "call", note: "Fresh" });
    expect(res.status).toBe(201);
    const lead = await Lead.findById(id).lean();
    expect(lead?.activities).toHaveLength(MAX_LEAD_ACTIVITIES);
    expect(lead?.activities.at(-1)?.note).toBe("Fresh");

    const audited = await AuditEvent.findOne({ action: "lead.activity_added", targetId: id }).lean();
    expect(audited?.metadata).toEqual({ type: "call" });
  });
});

describe("tenant users' auth events reach the workspace activity log", () => {
  it("password change and sign-out-everywhere appear in /client/audit-events", async () => {
    const changed = await agentA.put(`${API}/auth/password`).send({
      currentPassword: "Str0ngPassw0rd!",
      newPassword: "N3wStr0ngPassw0rd!",
      confirmNewPassword: "N3wStr0ngPassw0rd!",
    });
    expect(changed.status).toBe(200);

    const list = await agentA.get(`${API}/client/audit-events?action=auth.`);
    expect(list.status).toBe(200);
    const actions = (list.body.data as { action: string }[]).map((e) => e.action);
    expect(actions).toContain("auth.password_changed");

    const out = await agentA.post(`${API}/auth/logout-all`);
    expect(out.status).toBe(200);
    const event = await AuditEvent.findOne({ action: "auth.logout_all" }).lean();
    expect(String(event?.tenantId)).toBe(String(A.tenantId));
  });
});
