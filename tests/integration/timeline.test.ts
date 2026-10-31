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

let A: TenantFixture;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  A = await makeTenant("Alpha");
});

describe("timeline: experience and education", () => {
  it("stores kind, organization and website, and shows them on the public portfolio", async () => {
    const agent = await loginAs(A.email);
    const created = await agent.post(`${API}/client/timelines`).send({
      kind: "education",
      title: "B.Tech Computer Science",
      organization: "State Institute of Technology",
      organizationUrl: "https://university.example",
      description: "Graduated with honours.",
      from: "2017",
      to: "2021",
      status: "published",
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      kind: "education",
      organization: "State Institute of Technology",
    });

    const pub = await request(app).get(`${API}/public/portfolio/timelines`).set("X-Portfolio-Key", A.key);
    const entry = pub.body.data.find((t: { title: string }) => t.title === "B.Tech Computer Science");
    expect(entry).toMatchObject({
      kind: "education",
      organization: "State Institute of Technology",
      organizationUrl: "https://university.example",
    });
  });

  it("defaults to experience, keeps the kind on partial updates, and validates the website", async () => {
    const agent = await loginAs(A.email);
    const res = await agent
      .post(`${API}/client/timelines`)
      .send({ title: "Developer", organization: "Acme", description: "Built things.", from: "2020" });
    expect(res.body.data.kind).toBe("experience");
    const id = res.body.data._id as string;

    await agent.patch(`${API}/client/timelines/${id}`).send({ kind: "education" });
    const updated = await agent.patch(`${API}/client/timelines/${id}`).send({ title: "Lead developer" });
    expect(updated.body.data.kind).toBe("education");

    const bad = await agent
      .patch(`${API}/client/timelines/${id}`)
      .send({ organizationUrl: "javascript:alert(1)" });
    expect(bad.status).toBe(400);
    const cleared = await agent.patch(`${API}/client/timelines/${id}`).send({ organizationUrl: "" });
    expect(cleared.status).toBe(200);
  });
});
