/** "What I can help with": the services list on the portfolio profile. */
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  API,
  app,
  clearDb,
  loginAs,
  makeTenant,
  startDb,
  stopDb,
  type TenantFixture,
} from "../support/factories";

const PROFILE = `${API}/client/portfolio/profile`;
const LIST = [
  { title: "Payment integrations", description: "Webhooks that are safe to retry." },
  { title: "API design" },
];

let A: TenantFixture;
let B: TenantFixture;
let agent: Awaited<ReturnType<typeof loginAs>>;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  A = await makeTenant("Alpha");
  B = await makeTenant("Beta");
  agent = await loginAs(A.email);
});

const publicServices = async (key: string) =>
  (await request(app).get(`${API}/public/portfolio/profile`).set("X-Portfolio-Key", key)).body.data.services;

describe("profile services", () => {
  it("is absent until the owner adds one", async () => {
    expect(await publicServices(A.key)).toBeUndefined();
  });

  it("saves a JSON body in order, shows it publicly, and only for that tenant", async () => {
    const res = await agent.patch(PROFILE).send({ services: LIST });
    expect(res.status).toBe(200);
    expect(res.body.data.services).toEqual(LIST);
    expect(await publicServices(A.key)).toEqual(LIST);
    expect(await publicServices(B.key)).toBeUndefined();
  });

  it("accepts the dashboard's multipart form, keeps it on other edits, and can be cleared", async () => {
    await agent.patch(PROFILE).field("services", JSON.stringify(LIST)).expect(200);
    await agent.patch(PROFILE).send({ aboutMe: "Hello" }).expect(200);
    expect(await publicServices(A.key)).toEqual(LIST);
    await agent.patch(PROFILE).field("services", "[]").expect(200);
    expect(await publicServices(A.key)).toEqual([]);
  });

  it.each([
    ["more than 6", Array.from({ length: 7 }, (_, i) => ({ title: `Service ${i}` }))],
    ["an empty title", [{ title: " " }]],
    ["a long description", [{ title: "APIs", description: "x".repeat(241) }]],
    ["text that isn't a list", "nope"],
  ])("rejects %s", async (_, services) => {
    const res = await agent.patch(PROFILE).send({ services });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
  });

  it("drops unknown keys", async () => {
    const res = await agent.patch(PROFILE).send({ services: [{ title: "APIs", tenantId: B.tenantId }] });
    expect(res.body.data.services).toEqual([{ title: "APIs" }]);
  });
});
