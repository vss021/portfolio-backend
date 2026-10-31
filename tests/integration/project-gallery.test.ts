import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { mediaStorage } from "@/shared/infra/media-storage";

import {
  API,
  app,
  clearDb,
  loginAs,
  makeTenant,
  PNG,
  startDb,
  stopDb,
  type TenantFixture,
} from "../support/factories";

// The mocked `remove` does not use `this`, so referencing it unbound is safe.
// eslint-disable-next-line @typescript-eslint/unbound-method
const removeMedia = vi.mocked(mediaStorage.remove);

let A: TenantFixture;
let B: TenantFixture;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  A = await makeTenant("Alpha");
  B = await makeTenant("Bravo");
  removeMedia.mockClear();
});

type Agent = Awaited<ReturnType<typeof loginAs>>;
const png = { contentType: "image/png" };

/** POST n images in one request. */
const addImages = (agent: Agent, projectId: string, n: number) => {
  let req = agent.post(`${API}/client/projects/${projectId}/images`);
  for (let i = 0; i < n; i++) req = req.attach("images", PNG, { ...png, filename: `shot-${i}.png` });
  return req;
};

describe("project gallery", () => {
  it("adds several images at once and more later; the public project page shows them", async () => {
    const agent = await loginAs(A.email);
    const first = await addImages(agent, A.ids.project, 2);
    expect(first.status).toBe(201);
    expect(first.body.data.gallery).toHaveLength(2);

    const later = await addImages(agent, A.ids.project, 1);
    expect(later.body.data.gallery).toHaveLength(3);
    expect(later.body.data.gallery[0]).toMatchObject({ _id: expect.any(String), url: expect.any(String) });

    const pub = await request(app)
      .get(`${API}/public/portfolio/projects/${A.slugs.project}`)
      .set("X-Portfolio-Key", A.key);
    expect(pub.body.data.gallery).toHaveLength(3);
    expect(pub.body.data.gallery[0].url).toMatch(/^https:\/\//);
    expect(pub.body.data.gallery[0].public_id).toBeUndefined(); // public output is allowlisted
  });

  it("removes one image and deletes the stored file", async () => {
    const agent = await loginAs(A.email);
    const added = await addImages(agent, A.ids.project, 2);
    const [image] = added.body.data.gallery as { _id: string; url: string }[];

    const res = await agent.delete(`${API}/client/projects/${A.ids.project}/images/${image!._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.gallery).toHaveLength(1);
    expect(removeMedia).toHaveBeenCalledWith(
      expect.stringContaining(`tenants/${A.tenantId}/projects/`),
      A.tenantId,
    );
    expect((await agent.delete(`${API}/client/projects/${A.ids.project}/images/${image!._id}`)).status).toBe(
      404,
    );
  });

  it("caps the gallery at 12 images and validates files", async () => {
    const agent = await loginAs(A.email);
    expect((await addImages(agent, A.ids.project, 10)).status).toBe(201);
    const tooMany = await addImages(agent, A.ids.project, 3);
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.message).toMatch(/2 more images/);

    const none = await agent.post(`${API}/client/projects/${A.ids.project}/images`).field("x", "1");
    expect(none.status).toBe(400);
    const pdf = await agent
      .post(`${API}/client/projects/${A.ids.project}/images`)
      .attach("images", Buffer.from("%PDF-1.4"), { filename: "a.pdf", contentType: "application/pdf" });
    expect(pdf.status).toBe(400);
  });

  it("is tenant-scoped, and deleting a project deletes its gallery files", async () => {
    const agentB = await loginAs(B.email);
    expect((await addImages(agentB, A.ids.project, 1)).status).toBe(404);

    const agent = await loginAs(A.email);
    const added = await addImages(agent, A.ids.project, 2);
    expect(added.body.data.gallery).toHaveLength(2);
    removeMedia.mockClear();
    expect((await agent.delete(`${API}/client/projects/${A.ids.project}`)).status).toBe(200);
    // banner + 2 gallery images
    expect(removeMedia).toHaveBeenCalledTimes(3);
  });
});
