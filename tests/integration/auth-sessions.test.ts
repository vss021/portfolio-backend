import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AuditEvent } from "@/modules/audit";
import { AuthSession, tokenService } from "@/modules/auth";
import { userService } from "@/modules/users";
import { User } from "@/modules/users/user.model";
import { mailer } from "@/shared/infra/mailer";

import {
  API,
  app,
  clearDb,
  loginAs,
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

/** Logs in and returns the raw session cookie, so a test can replay it after logout. */
const loginCookie = async (email = A.email, password = PASSWORD): Promise<string> => {
  const res = await request(app).post(`${API}/auth/login`).send({ email, password });
  expect(res.status).toBe(200);
  const cookie = res.headers["set-cookie"]?.[0]?.split(";")[0];
  if (!cookie) throw new Error("no session cookie");
  return cookie;
};
const me = (cookie: string) => request(app).get(`${API}/auth/me`).set("Cookie", cookie);

describe("server-side sessions", () => {
  it("login records a session for the token's jti", async () => {
    const cookie = await loginCookie();
    const token = cookie.split("=")[1]!;
    const { jti, sub } = tokenService.verify(token);
    expect(jti).toBeTruthy();
    const session = await AuthSession.findOne({ jti }).lean();
    expect(String(session?.userId)).toBe(sub);
    expect(session?.revokedAt).toBeUndefined();
  });

  it("logout revokes the session server-side: a copied cookie stops working", async () => {
    const cookie = await loginCookie();
    expect((await me(cookie)).status).toBe(200);

    const out = await request(app).post(`${API}/auth/logout`).set("Cookie", cookie);
    expect(out.status).toBe(200);
    expect((await me(cookie)).status).toBe(401);
    expect(await AuditEvent.countDocuments({ action: "auth.logout" })).toBe(1);
  });

  it("logout without (or with a forged) cookie still succeeds and revokes nothing", async () => {
    expect((await request(app).post(`${API}/auth/logout`)).status).toBe(200);
    const forged = jwt.sign({ role: "client_admin" }, "not-the-secret-not-the-secret-123456", {
      subject: "x",
      jwtid: "y",
    });
    expect((await request(app).post(`${API}/auth/logout`).set("Cookie", `token=${forged}`)).status).toBe(200);
  });

  it("logout-all signs out every device, including the caller", async () => {
    const laptop = await loginCookie();
    const phone = await loginCookie();

    const res = await request(app).post(`${API}/auth/logout-all`).set("Cookie", laptop);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ revoked: 2 });
    expect(res.headers["set-cookie"]?.[0]).toMatch(/token=;/);
    expect((await me(laptop)).status).toBe(401);
    expect((await me(phone)).status).toBe(401);
  });

  it("logout-all requires a session", async () => {
    expect((await request(app).post(`${API}/auth/logout-all`)).status).toBe(401);
  });

  it("changing the password revokes other sessions and keeps the caller signed in", async () => {
    const other = await loginCookie();
    const agent = await loginAs(A.email);

    const res = await agent
      .put(`${API}/auth/password`)
      .send({ currentPassword: PASSWORD, newPassword: "N3wPassw0rd!x", confirmNewPassword: "N3wPassw0rd!x" });
    expect(res.status).toBe(200);
    expect((await agent.get(`${API}/auth/me`)).status).toBe(200);
    expect((await me(other)).status).toBe(401);
  });

  it("resetting the password revokes every existing session", async () => {
    const before = await loginCookie();
    const reset = await userService.createPasswordReset(A.email);

    const res = await request(app)
      .post(`${API}/auth/password/reset/${reset!.token}`)
      .send({ password: "N3wPassw0rd!x", confirmPassword: "N3wPassw0rd!x" });
    expect(res.status).toBe(200);
    expect((await me(before)).status).toBe(401);
  });

  it("rejects tokens without a jti (issued before server-side sessions) once", async () => {
    const user = await User.findOne({ email: A.email }).lean();
    const legacy = jwt.sign({ role: "client_admin" }, process.env.JWT_SECRET_KEY!, {
      subject: String(user!._id),
      issuer: "portfolio-api",
      audience: "portfolio-dashboard",
      expiresIn: "1h",
    });
    const res = await request(app).get(`${API}/auth/me`).set("Authorization", `Bearer ${legacy}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/sign in again/i);
  });

  it("rejects a validly signed token whose session does not exist", async () => {
    const user = await User.findOne({ email: A.email }).lean();
    const token = tokenService.sign(String(user!._id), "client_admin", "never-issued");
    expect((await request(app).get(`${API}/auth/me`).set("Authorization", `Bearer ${token}`)).status).toBe(
      401,
    );
  });

  it("a session cannot be used by another user (jti bound to its user)", async () => {
    const B = await makeTenant("Beta");
    const cookie = await loginCookie();
    const { jti } = tokenService.verify(cookie.split("=")[1]!);
    const userB = await User.findOne({ email: B.email }).lean();
    const stolen = tokenService.sign(String(userB!._id), "client_admin", jti!);
    expect((await request(app).get(`${API}/auth/me`).set("Authorization", `Bearer ${stolen}`)).status).toBe(
      401,
    );
  });
});

describe("password reset request", () => {
  it("responds without waiting for mail delivery, with the same message for any email", async () => {
    // A hung SMTP server must not delay (or reveal) the response.
    vi.mocked(mailer.send).mockImplementationOnce(() => new Promise(() => undefined));
    const known = await request(app).post(`${API}/auth/password/forgot`).send({ email: A.email });
    const unknown = await request(app)
      .post(`${API}/auth/password/forgot`)
      .send({ email: "nobody@example.com" });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(known.body.message).toBe(unknown.body.message);
  });
});
