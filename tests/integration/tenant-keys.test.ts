/**
 * Client Admin self-service key management: rotate, allowed origins and
 * early revocation of a rotated key. Always scoped to the caller's own tenant.
 */
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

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
let B: TenantFixture;
let agentA: Agent;

const keyIdOf = (token: string) => token.split("_")[1]!;
const publicProfile = (key: string) =>
  request(app).get(`${API}/public/portfolio/profile`).set("X-Portfolio-Key", key);

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  A = await makeTenant("Alpha");
  B = await makeTenant("Bravo");
  agentA = await loginAs(A.email);
});

describe("rotate own key", () => {
  it("returns a new token once and keeps the old key working during the grace window", async () => {
    const res = await agentA.post(`${API}/client/tenant-key/rotate`).send({});
    expect(res.status).toBe(201);
    const token: string = res.body.data.token;
    expect(token).toMatch(/^pk_[a-f0-9]{16}_[a-f0-9]{48}$/);

    expect((await publicProfile(token)).status).toBe(200);
    expect((await publicProfile(A.key)).status).toBe(200); // grace window

    const list = await agentA.get(`${API}/client/tenant-key`);
    const statuses = Object.fromEntries(
      (list.body.data as { keyId: string; status: string }[]).map((k) => [k.keyId, k.status]),
    );
    expect(statuses[keyIdOf(token)]).toBe("active");
    expect(statuses[keyIdOf(A.key)]).toBe("rotated");
    expect(JSON.stringify(list.body)).not.toContain("keyHash");
  });

  it("only rotates the caller's tenant", async () => {
    await agentA.post(`${API}/client/tenant-key/rotate`).send({});
    expect((await publicProfile(B.key)).status).toBe(200);
  });

  it("is not available to a Super Admin or a read-only workspace", async () => {
    const adminAgent = await makeSuperAdmin();
    expect((await adminAgent.post(`${API}/client/tenant-key/rotate`).send({})).status).toBe(403);

    const suspended = await makeTenant("Charlie", { status: "suspended" });
    const res = await (await loginAs(suspended.email)).post(`${API}/client/tenant-key/rotate`).send({});
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("TENANT_READ_ONLY");
  });
});

describe("allowed origins", () => {
  it("normalises entries to origins and removes duplicates", async () => {
    const res = await agentA.patch(`${API}/client/tenant-key/${keyIdOf(A.key)}/origins`).send({
      allowedOrigins: ["https://Example.com/some/path", "https://example.com", "http://localhost:5173"],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.allowedOrigins).toEqual(["https://example.com", "http://localhost:5173"]);
  });

  it("rejects entries that are not http(s) origins", async () => {
    for (const bad of ["example.com", "ftp://example.com", "javascript:alert(1)"]) {
      const res = await agentA
        .patch(`${API}/client/tenant-key/${keyIdOf(A.key)}/origins`)
        .send({ allowedOrigins: [bad] });
      expect(res.status, bad).toBe(400);
    }
  });

  it("cannot change another tenant's key", async () => {
    const res = await agentA
      .patch(`${API}/client/tenant-key/${keyIdOf(B.key)}/origins`)
      .send({ allowedOrigins: ["https://evil.example"] });
    expect(res.status).toBe(404);
  });
});

describe("revoke a rotated key", () => {
  it("ends the grace window immediately", async () => {
    await agentA.post(`${API}/client/tenant-key/rotate`).send({});
    const res = await agentA.post(`${API}/client/tenant-key/${keyIdOf(A.key)}/revoke`);
    expect(res.status).toBe(200);
    expect((await publicProfile(A.key)).status).toBe(401);
  });

  it("refuses to revoke the active key or another tenant's key", async () => {
    expect((await agentA.post(`${API}/client/tenant-key/${keyIdOf(A.key)}/revoke`)).status).toBe(409);
    expect((await agentA.post(`${API}/client/tenant-key/${keyIdOf(B.key)}/revoke`)).status).toBe(409);
    expect((await publicProfile(B.key)).status).toBe(200);
  });
});
