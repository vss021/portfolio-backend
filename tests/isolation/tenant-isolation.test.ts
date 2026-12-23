/**
 * PRD §15.3 – mandatory cross-tenant matrix. Release blocker.
 * Tenant A must not be able to read, list, count, update or delete any of
 * Tenant B's records through ANY route family (client, public, legacy).
 */
import { type Model } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AuditEvent } from "@/modules/audit";
import { CodingPlatform } from "@/modules/portfolio/coding-platforms/coding-platform.model";
import { Message } from "@/modules/portfolio/messages/message.model";
import { PortfolioProfile } from "@/modules/portfolio/profile/profile.model";
import { Project } from "@/modules/portfolio/projects/project.model";
import { Skill } from "@/modules/portfolio/skills/skill.model";
import { SoftwareApplication } from "@/modules/portfolio/software-applications/software-application.model";
import { Timeline } from "@/modules/portfolio/timelines/timeline.model";
import { tenantKeyService } from "@/modules/tenants";
import { TenantScopeError } from "@/shared/tenancy";

import {
  API,
  app,
  clearDb,
  loginAs,
  makeSuperAdmin,
  makeTenant,
  PNG,
  startDb,
  stopDb,
  type TenantFixture,
} from "../support/factories";

type Agent = Awaited<ReturnType<typeof loginAs>>;

let A: TenantFixture;
let B: TenantFixture;
let agentA: Agent;

beforeAll(startDb);
afterAll(stopDb);
/** The shared fixture has no coding platform; each tenant gets one here. */
const addCodingPlatform = async (t: TenantFixture, name: string) => {
  const doc = await CodingPlatform.create({
    tenantId: t.tenantId,
    name: `${name} Code`,
    profileUrl: "https://leetcode.com/u/x",
    status: "published",
    icon: { public_id: `tenants/${t.tenantId}/coding-platforms/seed`, url: "https://cdn.test/i.png" },
  });
  (t.ids as Record<string, string>).codingPlatform = String(doc._id);
};

beforeEach(async () => {
  await clearDb();
  A = await makeTenant("Alpha");
  B = await makeTenant("Bravo");
  await addCodingPlatform(A, "Alpha");
  await addCodingPlatform(B, "Bravo");
  agentA = await loginAs(A.email);
});

const RESOURCES = [
  {
    name: "projects",
    idKey: "project",
    legacy: "/project",
    model: Project,
    patch: { title: "Hijacked title" },
  },
  { name: "skills", idKey: "skill", legacy: "/skill", model: Skill, patch: { proficiency: 1 } },
  {
    name: "timelines",
    idKey: "timeline",
    legacy: "/timeline",
    model: Timeline,
    patch: { title: "Hijacked" },
  },
  {
    name: "software-applications",
    idKey: "app",
    legacy: "/softwareapplication",
    model: SoftwareApplication,
    patch: { name: "Hijacked" },
  },
  {
    name: "coding-platforms",
    idKey: "codingPlatform",
    legacy: null, // no legacy alias
    model: CodingPlatform,
    patch: { name: "Hijacked" },
  },
] as const;

const LEGACY_RESOURCES = RESOURCES.filter(
  (r): r is Extract<(typeof RESOURCES)[number], { legacy: string }> => r.legacy !== null,
);

const idOf = (t: TenantFixture, key: string): string => (t.ids as Record<string, string>)[key]!;
const idsOf = (items: { _id: string }[]) => items.map((i) => String(i._id));

describe.each(RESOURCES)("client API isolation: $name", ({ name, idKey, model, patch }) => {
  const bId = () => idOf(B, idKey);

  it("lists only the caller's records, with tenant-scoped counts", async () => {
    const res = await agentA.get(`${API}/client/${name}`);
    expect(res.status).toBe(200);
    expect(idsOf(res.body.data)).not.toContain(bId());
    const own = await model.countDocuments({ tenantId: A.tenantId });
    expect(res.body.meta.total).toBe(own);
  });

  it("cannot read another tenant's record by id (404, not 403)", async () => {
    const res = await agentA.get(`${API}/client/${name}/${bId()}`);
    expect(res.status).toBe(404);
  });

  it("cannot update another tenant's record", async () => {
    const res = await agentA.patch(`${API}/client/${name}/${bId()}`).send(patch);
    expect(res.status).toBe(404);
    const after = await (model as unknown as Model<Record<string, unknown>>)
      .findOne({ _id: bId(), tenantId: B.tenantId })
      .lean();
    for (const [k, v] of Object.entries(patch)) expect((after as Record<string, unknown>)[k]).not.toBe(v);
  });

  it("cannot delete another tenant's record", async () => {
    const res = await agentA.delete(`${API}/client/${name}/${bId()}`);
    expect(res.status).toBe(404);
    expect(await model.countDocuments({ _id: bId(), tenantId: B.tenantId })).toBe(1);
  });

  it("cannot reorder another tenant's record (all-or-nothing)", async () => {
    const own = idOf(A, idKey);
    const res = await agentA.put(`${API}/client/${name}/order`).send({ ids: [own, bId()] });
    expect(res.status).toBe(404);
    const docs = await (model as unknown as Model<{ sortOrder: number }>)
      .find({ _id: { $in: [own, bId()] }, tenantId: { $in: [A.tenantId, B.tenantId] } })
      .lean();
    expect(docs.map((d) => d.sortOrder)).toEqual([0, 0]); // nothing changed in either tenant
  });
});

describe.each(LEGACY_RESOURCES)("legacy alias isolation: $legacy", ({ legacy, idKey, model }) => {
  it("legacy list with a session shows only the caller's tenant", async () => {
    const res = await agentA.get(`${API}${legacy}/getall`);
    expect(res.status).toBe(200);
    const key = Object.keys(res.body).find((k) => Array.isArray(res.body[k]))!;
    expect(idsOf(res.body[key])).not.toContain(idOf(B, idKey));
  });

  it("legacy get/delete of another tenant's record is 404", async () => {
    expect((await agentA.get(`${API}${legacy}/get/${idOf(B, idKey)}`)).status).toBe(404);
    expect((await agentA.delete(`${API}${legacy}/delete/${idOf(B, idKey)}`)).status).toBe(404);
    expect(await model.countDocuments({ _id: idOf(B, idKey), tenantId: B.tenantId })).toBe(1);
  });
});

describe("activity log (audit) isolation", () => {
  it("a tenant sees only its own events, whatever it puts in the query", async () => {
    // One event in each tenant.
    await agentA.patch(`${API}/client/portfolio/profile`).send({ headline: "A" });
    const agentB = await loginAs(B.email);
    await agentB.patch(`${API}/client/portfolio/profile`).send({ headline: "B" });

    const res = await agentA.get(`${API}/client/audit-events?tenantId=${B.tenantId}&limit=100`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    const own = await AuditEvent.find({ tenantId: A.tenantId }).select("_id").lean();
    const ownIds = new Set(own.map((e) => String(e._id)));
    for (const item of res.body.data as { id: string; tenant?: unknown }[]) {
      expect(ownIds.has(item.id)).toBe(true);
      expect(item.tenant).toBeUndefined();
    }
    expect(res.body.meta.total).toBe(res.body.data.length);
  });

  it("the platform audit log is closed to tenants and to publishable keys", async () => {
    expect((await agentA.get(`${API}/admin/audit-events`)).status).toBe(403);
    const asKey = await request(app).get(`${API}/client/audit-events`).set("X-Portfolio-Key", A.key);
    expect(asKey.status).toBe(401);
  });

  it("a Super Admin has no tenant activity log (no tenant)", async () => {
    const ops = await makeSuperAdmin();
    expect((await ops.get(`${API}/client/audit-events`)).status).toBe(403);
  });
});

describe("messages isolation", () => {
  it("lists, marks and deletes only own messages", async () => {
    const list = await agentA.get(`${API}/client/messages`);
    expect(idsOf(list.body.data)).toEqual([A.ids.message]);
    expect((await agentA.patch(`${API}/client/messages/${B.ids.message}/read`).send({})).status).toBe(404);
    expect((await agentA.delete(`${API}/client/messages/${B.ids.message}`)).status).toBe(404);
    expect((await agentA.delete(`${API}/message/delete/${B.ids.message}`)).status).toBe(404);
    const legacy = await agentA.get(`${API}/message/getall`);
    expect(idsOf(legacy.body.messages)).toEqual([A.ids.message]);
  });

  it("public contact submissions land in the key's tenant only", async () => {
    const res = await request(app)
      .post(`${API}/public/contact-messages`)
      .set("X-Portfolio-Key", B.key)
      .send({ senderName: "Visitor", subject: "Hi B", message: "For bravo only" });
    expect(res.status).toBe(201);
    expect(await Message.countDocuments({ tenantId: B.tenantId, subject: "Hi B" })).toBe(1);
    expect(await Message.countDocuments({ tenantId: A.tenantId, subject: "Hi B" })).toBe(0);
  });

  it("a publishable key can never list messages", async () => {
    const res = await request(app).get(`${API}/client/messages`).set("X-Portfolio-Key", A.key);
    expect(res.status).toBe(401);
  });
});

describe("profile isolation", () => {
  it("reads and updates only the caller's profile", async () => {
    const get = await agentA.get(`${API}/client/portfolio/profile`);
    expect(get.body.data.fullName).toBe("Alpha Person");
    const upd = await agentA.patch(`${API}/client/portfolio/profile`).send({ headline: "Alpha headline" });
    expect(upd.status).toBe(200);
    const bProfile = await PortfolioProfile.findOne({ tenantId: B.tenantId }).lean();
    expect(bProfile?.headline).toBeUndefined();
  });
});

describe("forged tenant context is ignored", () => {
  it("tenantId in body, query or header cannot switch tenants", async () => {
    const created = await agentA
      .post(`${API}/client/timelines?tenantId=${B.tenantId}`)
      .set("X-Tenant-Id", B.tenantId)
      .send({ title: "Forged", description: "x", from: "2021", tenantId: B.tenantId });
    expect(created.status).toBe(201);
    const doc = await Timeline.findOne({ tenantId: A.tenantId, title: "Forged" }).lean();
    expect(doc).not.toBeNull();
    expect(await Timeline.countDocuments({ tenantId: B.tenantId, title: "Forged" })).toBe(0);

    const list = await agentA
      .get(`${API}/client/projects?tenantId=${B.tenantId}`)
      .set("X-Tenant-Id", B.tenantId);
    expect(idsOf(list.body.data)).not.toContain(B.ids.project);
  });
});

describe("public API (publishable key)", () => {
  const pub = (path: string, key?: string) => {
    const r = request(app).get(`${API}/public/portfolio${path}`);
    return key ? r.set("X-Portfolio-Key", key) : r;
  };

  it("returns only the key tenant's PUBLISHED records with allowlisted fields", async () => {
    const res = await pub("/projects", A.key);
    expect(res.status).toBe(200);
    expect(idsOf(res.body.data)).toEqual([A.ids.project]); // no draft, no B
    expect(res.body.meta.total).toBe(1);
    const item = res.body.data[0];
    expect(item.tenantId).toBeUndefined();
    expect(item.status).toBeUndefined();
    expect(item.projectBanner.public_id).toBeUndefined();
    expect(res.headers.vary).toMatch(/X-Portfolio-Key/i);
  });

  it("resolves slugs per tenant and hides drafts and other tenants", async () => {
    const own = await pub(`/projects/${A.slugs.project}`, A.key);
    expect(own.body.data.title).toBe("Alpha Project");
    const other = await pub(`/projects/${A.slugs.project}`, B.key);
    expect(other.body.data.title).toBe("Bravo Project");
    expect((await pub(`/projects/${A.slugs.draftProject}`, A.key)).status).toBe(404);
    expect((await pub(`/projects/${B.ids.project}`, A.key)).status).toBe(404);
  });

  it("never exposes private profile fields unless opted in", async () => {
    const res = await pub("/profile", A.key);
    expect(res.body.data.fullName).toBe("Alpha Person");
    expect(res.body.data.contactEmail).toBeUndefined();
    expect(res.body.data.phone).toBeUndefined();
  });

  it("rejects missing, malformed and revoked keys", async () => {
    expect((await pub("/projects")).status).toBe(401);
    expect((await pub("/projects", "pk_nope")).status).toBe(401);
    await tenantKeyService.revokeAll(A.tenantId, { reason: "test" });
    expect((await pub("/projects", A.key)).status).toBe(401);
  });

  it("hides tenants that are not publicly visible (same 404 for every reason)", async () => {
    const hidden = await makeTenant("Hidden", { status: "suspended", publicAccessEnabled: false });
    const provisioning = await makeTenant("Prov", { status: "provisioning" });
    expect((await pub("/projects", hidden.key)).status).toBe(404);
    expect((await pub("/projects", provisioning.key)).status).toBe(404);
  });

  it("a publishable key grants no write or dashboard access", async () => {
    const asKey = (r: request.Test) => r.set("X-Portfolio-Key", A.key);
    expect(
      (
        await asKey(
          request(app).post(`${API}/client/timelines`).send({ title: "x", description: "y", from: "1" }),
        )
      ).status,
    ).toBe(401);
    expect((await asKey(request(app).delete(`${API}/project/delete/${A.ids.project}`))).status).toBe(401);
    expect((await asKey(request(app).get(`${API}/client/projects`))).status).toBe(401);
  });

  it("legacy public routes without a key fail closed when no default tenant is configured", async () => {
    expect((await request(app).get(`${API}/project/getall`)).status).toBe(401);
  });

  it("legacy public routes accept the key and never leak drafts", async () => {
    const res = await request(app).get(`${API}/project/getall`).set("X-Portfolio-Key", A.key);
    expect(res.status).toBe(200);
    expect(idsOf(res.body.projects)).toEqual([A.ids.project]);
  });
});

describe("tenant status and role policy", () => {
  it("super admin has no routine access to tenant content", async () => {
    const ops = await makeSuperAdmin();
    expect((await ops.get(`${API}/client/projects`)).status).toBe(403);
    expect((await ops.get(`${API}/client/messages`)).status).toBe(403);
  });

  it("suspended tenant: dashboard read-only", async () => {
    const S = await makeTenant("Susp", { status: "suspended" });
    const agent = await loginAs(S.email);
    expect((await agent.get(`${API}/client/projects`)).status).toBe(200);
    const write = await agent
      .post(`${API}/client/timelines`)
      .send({ title: "x", description: "y", from: "1" });
    expect(write.status).toBe(403);
  });
});

describe("content creation is scoped and audited", () => {
  it("client create defaults to draft, generates a per-tenant slug and uploads under the tenant prefix", async () => {
    const res = await agentA
      .post(`${API}/client/projects`)
      .field("title", "Shared Slug")
      .field("description", "Created through the API")
      .field("gitRepoLink", "https://github.com/a/b")
      .field("technologies", "TS")
      .field("stack", "MERN")
      .field("deployed", "Yes")
      .attach("projectBanner", PNG, { filename: "b.png", contentType: "image/png" });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("draft");
    expect(res.body.data.slug).toBe("shared-slug-2"); // "shared-slug" taken in A only
    expect(res.body.data.projectBanner.public_id.startsWith(`tenants/${A.tenantId}/projects/`)).toBe(true);
  });

  it("legacy create publishes by default (pre-tenancy dashboard has no publish UI)", async () => {
    const res = await agentA
      .post(`${API}/timeline/add`)
      .send({ title: "Legacy", description: "x", from: "2019" });
    expect(res.status).toBe(201);
    expect(res.body.timeline.status).toBe("published");
  });
});

describe("fail-closed repository guard", () => {
  it("throws on tenant-owned queries without a tenantId filter", async () => {
    await expect(Project.find({}).exec()).rejects.toBeInstanceOf(TenantScopeError);
    await expect(Skill.countDocuments({}).exec()).rejects.toBeInstanceOf(TenantScopeError);
    await expect(Message.deleteMany({}).exec()).rejects.toBeInstanceOf(TenantScopeError);
    await expect(Project.aggregate([{ $match: {} }]).exec()).rejects.toBeInstanceOf(TenantScopeError);
  });
});
