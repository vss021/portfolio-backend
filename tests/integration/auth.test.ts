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

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  A = await makeTenant("Alpha");
});

describe("auth", () => {
  it("login sets an httpOnly cookie and never returns the token in the body", async () => {
    const res = await request(app).post(`${API}/auth/login`).send({ email: A.email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]?.[0]).toMatch(/token=.*HttpOnly/i);
    expect(JSON.stringify(res.body)).not.toMatch(/eyJ/); // no JWT anywhere in the body
  });

  it("generic error for unknown email and wrong password; failures are audited", async () => {
    const a = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: "nobody@example.com", password: "x" });
    const b = await request(app).post(`${API}/auth/login`).send({ email: A.email, password: "wrong" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.message).toBe(b.body.message);
    expect(await AuditEvent.countDocuments({ action: "auth.login", outcome: "failure" })).toBe(2);
  });

  it("/auth/me returns role permissions and the user's workspace", async () => {
    const agent = await loginAs(A.email);
    const res = await agent.get(`${API}/auth/me`);
    expect(res.body.data.user.role).toBe("client_admin");
    expect(res.body.data.permissions).toContain("portfolio:write");
    expect(res.body.data.permissions).not.toContain("tenants:manage:any");
    expect(res.body.data.tenant.slug).toBe("alpha");
    expect(res.headers["cache-control"]).toMatch(/no-store/);
  });

  it("legacy /user/me returns the merged user+profile shape the old dashboard reads", async () => {
    const agent = await loginAs(A.email);
    const res = await agent.get(`${API}/user/me`);
    expect(res.body.user.email).toBe(A.email);
    expect(res.body.user.aboutMe).toBe("About Alpha");
    expect(res.body.user.password).toBeUndefined();
  });

  it("super admin gets platform permissions and no tenant", async () => {
    const ops = await makeSuperAdmin();
    const res = await ops.get(`${API}/auth/me`);
    expect(res.body.data.tenant).toBeNull();
    expect(res.body.data.permissions).toContain("tenants:manage:any");
    expect(res.body.data.permissions).not.toContain("portfolio:read");
  });

  it("public registration no longer exists", async () => {
    const res = await request(app).post(`${API}/user/register`).send({});
    expect(res.status).toBe(404);
  });

  it("CSRF: state-changing cookie requests from unknown origins are rejected", async () => {
    const agent = await loginAs(A.email);
    const res = await agent
      .post(`${API}/client/timelines`)
      .set("Origin", "https://evil.example")
      .send({ title: "x", description: "y", from: "1" });
    expect(res.status).toBe(403);
  });

  it.each([
    "/admin/leads/abc/stage",
    "/client/projects/abc",
    "/client/messages/abc/read",
    "/user/me/profile/update",
  ])("dashboard preflight allows PATCH/PUT/DELETE with credentials: %s", async (path) => {
    const res = await request(app)
      .options(`${API}${path}`)
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "PATCH")
      .set("Access-Control-Request-Headers", "content-type");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
    expect(res.headers["access-control-allow-methods"]).toMatch(/PATCH/);
    expect(res.headers["access-control-allow-methods"]).toMatch(/DELETE/);
  });

  it("development accepts loopback aliases (127.0.0.1) but still rejects foreign origins", async () => {
    const preflight = (origin: string) =>
      request(app)
        .options(`${API}/admin/leads/abc/stage`)
        .set("Origin", origin)
        .set("Access-Control-Request-Method", "PATCH");
    const loopback = await preflight("http://127.0.0.1:5173");
    expect(loopback.status).toBe(204);
    expect(loopback.headers["access-control-allow-origin"]).toBe("http://127.0.0.1:5173");
    const foreign = await preflight("https://evil.example");
    expect(foreign.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("error responses (404) still carry CORS headers so the browser shows the real error", async () => {
    const res = await request(app).get(`${API}/does-not-exist`).set("Origin", "http://localhost:5173");
    expect(res.status).toBe(404);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  it("public CORS allows any origin without credentials", async () => {
    const res = await request(app)
      .options(`${API}/public/portfolio/projects`)
      .set("Origin", "https://client-site.example")
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "x-portfolio-key");
    expect(res.headers["access-control-allow-origin"]).toBe("https://client-site.example");
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });
});
