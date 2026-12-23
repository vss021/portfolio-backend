import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { env } from "@/config/env";
import { describeMongoUri, isLocalMongoUri, mongoHosts } from "@/config/mongo-uri";
import { assertDevSeedTarget, assertProductionSeedConfirmed } from "@/database/seeds/seed-guard";
import { userService } from "@/modules/users";
import { User } from "@/modules/users/user.model";
import { redactUrl } from "@/shared/http/middleware/request-context";
import { ROLES } from "@/shared/rbac";

import {
  API,
  app,
  clearDb,
  loginAs,
  makeTenant,
  PASSWORD,
  PNG,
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

const SVG_OK = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect/></svg>');
const svgWith = (inner: string) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">${inner}</svg>`);

describe("multipart gate: uploads parse only where accepted, after origin + auth", () => {
  it("answers 415 to multipart on endpoints that never take files", async () => {
    const res = await request(app)
      .post(`${API}/public/contact-messages`)
      .set("X-Portfolio-Key", A.key)
      .field("senderName", "Eve")
      .attach("file", PNG, { filename: "x.png", contentType: "image/png" });
    expect(res.status).toBe(415);
    expect(res.body.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("refuses anonymous multipart on upload paths before parsing (401)", async () => {
    const res = await request(app)
      .post(`${API}/client/projects`)
      .field("title", "x")
      .attach("projectBanner", PNG, { filename: "b.png", contentType: "image/png" });
    expect(res.status).toBe(401);
  });

  it("refuses cross-site multipart before parsing (403)", async () => {
    const agent = await loginAs(A.email);
    const res = await agent
      .post(`${API}/client/projects`)
      .set("Origin", "https://evil.example")
      .attach("projectBanner", PNG, { filename: "b.png", contentType: "image/png" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("ORIGIN_NOT_ALLOWED");
  });

  it("JSON requests are unaffected", async () => {
    const agent = await loginAs(A.email);
    expect((await agent.get(`${API}/client/projects`)).status).toBe(200);
  });
});

describe("upload content checks", () => {
  it("rejects a file whose bytes do not match its declared image type", async () => {
    const agent = await loginAs(A.email);
    const res = await agent
      .post(`${API}/client/skills`)
      .field("title", "Fake")
      .field("proficiency", "50")
      .attach("svg", Buffer.from("MZ\x90\x00 not an image"), { filename: "x.png", contentType: "image/png" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/does not match its file type/);
  });

  it("accepts a genuine PNG", async () => {
    const agent = await loginAs(A.email);
    const res = await agent
      .post(`${API}/client/skills`)
      .field("title", "Real")
      .field("proficiency", "50")
      .attach("svg", PNG, { filename: "x.png", contentType: "image/png" });
    expect(res.status).toBe(201);
  });

  it("accepts a clean SVG icon", async () => {
    const agent = await loginAs(A.email);
    const res = await agent
      .post(`${API}/client/skills`)
      .field("title", "Clean")
      .field("proficiency", "50")
      .attach("svg", SVG_OK, { filename: "i.svg", contentType: "image/svg+xml" });
    expect(res.status).toBe(201);
  });

  it.each([
    ["script tag", "<script>alert(1)</script>"],
    ["event handler", '<rect onload="alert(1)"/>'],
    ["javascript: URL", '<a href="javascript:alert(1)"><rect/></a>'],
    ["foreignObject", "<foreignObject><div/></foreignObject>"],
  ])("rejects an SVG with %s", async (_label, inner) => {
    const agent = await loginAs(A.email);
    const res = await agent
      .post(`${API}/client/skills`)
      .field("title", "Bad")
      .field("proficiency", "50")
      .attach("svg", svgWith(inner), { filename: "i.svg", contentType: "image/svg+xml" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/scripts or embedded content/);
  });

  it("rejects a 'PDF' resume that is not a PDF", async () => {
    const agent = await loginAs(A.email);
    const res = await agent
      .patch(`${API}/client/portfolio/profile`)
      .attach("resume", Buffer.from("<html>phish</html>"), {
        filename: "cv.pdf",
        contentType: "application/pdf",
      });
    expect(res.status).toBe(400);
  });
});

describe("log redaction", () => {
  it.each([
    ["/api/v1/auth/password/reset/abc123", "/api/v1/auth/password/reset/[redacted]"],
    ["/api/v1/user/password/reset/abc123?x=1", "/api/v1/user/password/reset/[redacted]?x=1"],
    ["/api/v1/public/invitations/tok123", "/api/v1/public/invitations/[redacted]"],
    ["/api/v1/public/invitations/tok123/accept", "/api/v1/public/invitations/[redacted]/accept"],
    ["/api/v1/x?token=secret&page=2", "/api/v1/x?token=[redacted]&page=2"],
    ["/api/v1/client/projects?page=2", "/api/v1/client/projects?page=2"],
  ])("%s → %s", (url, expected) => {
    expect(redactUrl(url)).toBe(expected);
  });
});

describe("legacy profile update", () => {
  const url = `${API}/user/me/profile/update`;

  it("refuses an email change without the current password", async () => {
    const agent = await loginAs(A.email);
    const res = await agent.put(url).send({ email: "new@example.com" });
    expect(res.status).toBe(400);
    expect(await User.exists({ email: "new@example.com" })).toBeNull();
  });

  it("refuses an email change with a wrong password", async () => {
    const agent = await loginAs(A.email);
    const res = await agent.put(url).send({ email: "new@example.com", currentPassword: "wrong-Passw0rd" });
    expect(res.status).toBe(400);
  });

  it("changes the email with the current password, and allows re-sending the same email", async () => {
    const agent = await loginAs(A.email);
    expect((await agent.put(url).send({ email: A.email, fullName: "Alpha Person" })).status).toBe(200);
    const res = await agent.put(url).send({ email: "new@example.com", currentPassword: PASSWORD });
    expect(res.status).toBe(200);
    expect(await User.exists({ email: "new@example.com" })).not.toBeNull();
  });

  it("GET /user/logout is no longer a state-changing GET (405, Allow: POST)", async () => {
    const res = await request(app).get(`${API}/user/logout`);
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });
});

describe("health", () => {
  it("shows environment details outside production only", async () => {
    const dev = await request(app).get(`${API}/health`);
    expect(dev.body.environment).toBe("test");

    const mutableEnv = env as { isProduction: boolean };
    mutableEnv.isProduction = true;
    try {
      const prod = await request(app).get(`${API}/health`);
      expect(prod.body).toEqual({ success: true, status: "ok" });
    } finally {
      mutableEnv.isProduction = false;
    }
  });
});

describe("database target guards", () => {
  const ATLAS = "mongodb+srv://user:s3cret@cluster0.abcde.mongodb.net/?retryWrites=true";
  const LOCAL = "mongodb://127.0.0.1:27017";

  it("classifies URIs without exposing credentials", () => {
    expect(isLocalMongoUri(LOCAL)).toBe(true);
    expect(isLocalMongoUri("mongodb://localhost,127.0.0.1:27018/db")).toBe(true);
    expect(isLocalMongoUri("mongodb://admin:pw@[::1]:27017")).toBe(true);
    expect(isLocalMongoUri(ATLAS)).toBe(false);
    expect(isLocalMongoUri("mongodb://db.internal:27017")).toBe(false);
    expect(isLocalMongoUri("mongodb://localhost,db.internal")).toBe(false);
    expect(mongoHosts(ATLAS)).toEqual(["cluster0.abcde.mongodb.net"]);
    expect(describeMongoUri(ATLAS)).not.toMatch(/s3cret|user/);
  });

  it("dev seed: local ok; remote needs --allow-remote; --wipe never runs remotely", () => {
    expect(() => assertDevSeedTarget({}, LOCAL)).not.toThrow();
    expect(() => assertDevSeedTarget({ wipe: true }, LOCAL)).not.toThrow();
    expect(() => assertDevSeedTarget({}, ATLAS)).toThrow(/remote database/);
    expect(() => assertDevSeedTarget({ "allow-remote": true }, ATLAS)).not.toThrow();
    expect(() => assertDevSeedTarget({ wipe: true, "allow-remote": true }, ATLAS)).toThrow(/--wipe/);
  });

  it("production seed always needs --confirm, whatever NODE_ENV says", () => {
    expect(() => assertProductionSeedConfirmed({}, LOCAL)).toThrow(/--confirm/);
    expect(() => assertProductionSeedConfirmed({ confirm: true }, LOCAL)).not.toThrow();
  });
});

describe("set-role (ops)", () => {
  it("moves an account between platform and tenant roles under update validators", async () => {
    await User.create({
      fullName: "Ops",
      email: "ops@example.com",
      password: PASSWORD,
      role: ROLES.SUPER_ADMIN,
    });

    expect(await userService.setRole("ops@example.com", ROLES.CLIENT_ADMIN, A.tenantId)).toBe(true);
    let ops = await User.findOne({ email: "ops@example.com" }).lean();
    expect(ops?.role).toBe(ROLES.CLIENT_ADMIN);
    expect(String(ops?.tenantId)).toBe(A.tenantId);

    expect(await userService.setRole("ops@example.com", ROLES.SUPER_ADMIN)).toBe(true);
    ops = await User.findOne({ email: "ops@example.com" }).lean();
    expect(ops?.role).toBe(ROLES.SUPER_ADMIN);
    expect(ops?.tenantId).toBeUndefined();
  });

  it("still refuses a tenant role without a tenant, and a platform role with one", async () => {
    await User.create({
      fullName: "Ops",
      email: "ops@example.com",
      password: PASSWORD,
      role: ROLES.SUPER_ADMIN,
    });
    await expect(userService.setRole("ops@example.com", ROLES.CLIENT_ADMIN)).rejects.toThrow(
      /requires a tenant/,
    );
    await expect(
      User.updateOne(
        { email: "ops@example.com" },
        { $set: { role: ROLES.SUPER_ADMIN, tenantId: A.tenantId } },
        { runValidators: true },
      ),
    ).rejects.toThrow(/tenantId is required for tenant roles and forbidden/);
  });
});
