import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AuditEvent } from "@/modules/audit";

import {
  API,
  app,
  clearDb,
  loginAs,
  makeSuperAdmin,
  makeTenant,
  PASSWORD,
  startDb,
  stopDb,
  type TenantFixture,
} from "../support/factories";

let A: TenantFixture;
let B: TenantFixture;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  A = await makeTenant("Alpha");
  B = await makeTenant("Beta");
});

describe("account: profile", () => {
  it("requires a session", async () => {
    const res = await request(app).get(`${API}/account`);
    expect(res.status).toBe(401);
  });

  it("returns defaults for accounts that never saved preferences", async () => {
    const agent = await loginAs(A.email);
    const res = await agent.get(`${API}/account`);
    expect(res.status).toBe(200);
    expect(res.body.data.preferences).toMatchObject({ theme: "dark", accent: "violet", sidebar: "expanded" });
    expect(res.body.data.password).toBeUndefined();
    expect(res.headers["cache-control"]).toMatch(/no-store/);
  });

  it("updates personal details, clears with empty strings and is audited", async () => {
    const agent = await loginAs(A.email);
    const res = await agent.patch(`${API}/account/profile`).send({
      fullName: "Alpha Owner",
      phone: "+91 98765 43210",
      jobTitle: "Founder",
      bio: "Builds things.",
      timezone: "Asia/Kolkata",
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      fullName: "Alpha Owner",
      jobTitle: "Founder",
      timezone: "Asia/Kolkata",
    });

    const cleared = await agent
      .patch(`${API}/account/profile`)
      .send({ fullName: "Alpha Owner", jobTitle: "" });
    expect(cleared.body.data.jobTitle).toBeNull();
    expect(cleared.body.data.phone).toBe("+91 98765 43210");

    const me = await agent.get(`${API}/auth/me`);
    expect(me.body.data.user.fullName).toBe("Alpha Owner");
    expect(await AuditEvent.countDocuments({ action: "account.profile_updated" })).toBe(2);
  });

  it("rejects invalid values and unknown fields (role escalation)", async () => {
    const agent = await loginAs(A.email);
    const tz = await agent.patch(`${API}/account/profile`).send({ fullName: "A A", timezone: "Mars/Base" });
    expect(tz.status).toBe(400);
    const role = await agent.patch(`${API}/account/profile`).send({ fullName: "A A", role: "super_admin" });
    expect(role.status).toBe(400);
  });

  it("changing the email requires the current password and a free address", async () => {
    const agent = await loginAs(A.email);
    const missing = await agent
      .patch(`${API}/account/profile`)
      .send({ fullName: "A A", email: "new@example.com" });
    expect(missing.status).toBe(400);
    expect(missing.body.errors[0].field).toBe("currentPassword");

    const taken = await agent
      .patch(`${API}/account/profile`)
      .send({ fullName: "A A", email: B.email, currentPassword: PASSWORD });
    expect(taken.status).toBe(409);

    const ok = await agent
      .patch(`${API}/account/profile`)
      .send({ fullName: "A A", email: "new@example.com", currentPassword: PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.data.email).toBe("new@example.com");
    await expect(loginAs("new@example.com")).resolves.toBeDefined();
  });
});

describe("account: panel preferences", () => {
  it("merges partial updates, shows them on /auth/me and resets to defaults", async () => {
    const agent = await loginAs(A.email);
    await agent.patch(`${API}/account/preferences`).send({ accent: "emerald", sidebar: "collapsed" });
    const res = await agent.patch(`${API}/account/preferences`).send({ density: "compact" });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      accent: "emerald",
      sidebar: "collapsed",
      density: "compact",
      theme: "dark",
    });

    const me = await agent.get(`${API}/auth/me`);
    expect(me.body.data.user.preferences.accent).toBe("emerald");

    const reset = await agent.delete(`${API}/account/preferences`);
    expect(reset.body.data.accent).toBe("violet");
  });

  it("validates values and the landing page", async () => {
    const agent = await loginAs(A.email);
    expect((await agent.patch(`${API}/account/preferences`).send({ accent: "neon" })).status).toBe(400);
    expect((await agent.patch(`${API}/account/preferences`).send({})).status).toBe(400);
    const external = await agent
      .patch(`${API}/account/preferences`)
      .send({ landingPage: "https://evil.example" });
    expect(external.status).toBe(400);
  });

  it("is per user: one account's settings never affect another", async () => {
    const a = await loginAs(A.email);
    await a.patch(`${API}/account/preferences`).send({ theme: "light" });
    const b = await loginAs(B.email);
    expect((await b.get(`${API}/account`)).body.data.preferences.theme).toBe("dark");
  });

  it("works for super admins too", async () => {
    const ops = await makeSuperAdmin();
    const res = await ops.patch(`${API}/account/preferences`).send({ landingPage: "/dashboard/onboarding" });
    expect(res.status).toBe(200);
    expect(res.body.data.landingPage).toBe("/dashboard/onboarding");
  });
});
