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

/** POST n banner images in one request. */
const addBanners = (agent: Agent, projectId: string, n: number) => {
  let req = agent.post(`${API}/client/projects/${projectId}/banners`);
  for (let i = 0; i < n; i++) req = req.attach("banners", PNG, { ...png, filename: `cover-${i}.png` });
  return req;
};

interface Img {
  _id: string;
  url: string;
}

describe("project banner images", () => {
  it("adds several banners at once; the public project shows the cover and the extra banners", async () => {
    const agent = await loginAs(A.email);
    const res = await addBanners(agent, A.ids.project, 3);
    expect(res.status).toBe(201);
    expect(res.body.message).toBe("3 banner images added.");
    expect(res.body.data.banners).toHaveLength(3);
    expect(res.body.data.gallery).toHaveLength(0); // separate from the gallery

    const pub = await request(app)
      .get(`${API}/public/portfolio/projects/${A.slugs.project}`)
      .set("X-Portfolio-Key", A.key);
    expect(pub.body.data.projectBanner.url).toMatch(/^https:\/\//);
    expect(pub.body.data.banners).toHaveLength(3);
    expect(pub.body.data.banners[0].public_id).toBeUndefined(); // allowlisted output
  });

  it("caps extra banners at 5", async () => {
    const agent = await loginAs(A.email);
    expect((await addBanners(agent, A.ids.project, 4)).status).toBe(201);
    const tooMany = await addBanners(agent, A.ids.project, 2);
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.message).toMatch(/1 more banner image /);
    expect((await addBanners(agent, A.ids.project, 6)).status).toBe(400); // over the per-request max
  });

  it("makes a banner the cover by swapping it with the current cover, without touching storage", async () => {
    const agent = await loginAs(A.email);
    const added = await addBanners(agent, A.ids.project, 2);
    const oldCoverUrl = added.body.data.projectBanner.url as string;
    const chosen = (added.body.data.banners as Img[])[1]!;
    removeMedia.mockClear();

    const res = await agent.post(`${API}/client/projects/${A.ids.project}/banners/${chosen._id}/cover`);
    expect(res.status).toBe(200);
    expect(res.body.data.projectBanner.url).toBe(chosen.url);
    const banners = res.body.data.banners as Img[];
    expect(banners).toHaveLength(2);
    expect(banners[1]).toMatchObject({ _id: chosen._id, url: oldCoverUrl });
    expect(removeMedia).not.toHaveBeenCalled();

    const unknown = await agent.post(
      `${API}/client/projects/${A.ids.project}/banners/${A.ids.project}/cover`,
    );
    expect(unknown.status).toBe(404);
  });

  it("removes a banner and deletes its file; deleting the project deletes every banner file", async () => {
    const agent = await loginAs(A.email);
    const added = await addBanners(agent, A.ids.project, 2);
    const [first] = added.body.data.banners as Img[];

    const res = await agent.delete(`${API}/client/projects/${A.ids.project}/banners/${first!._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.banners).toHaveLength(1);
    expect(removeMedia).toHaveBeenCalledWith(
      expect.stringContaining(`tenants/${A.tenantId}/projects/`),
      A.tenantId,
    );

    removeMedia.mockClear();
    expect((await agent.delete(`${API}/client/projects/${A.ids.project}`)).status).toBe(200);
    expect(removeMedia).toHaveBeenCalledTimes(2); // cover + 1 extra banner
  });

  it("is tenant-scoped and audited", async () => {
    const agentB = await loginAs(B.email);
    expect((await addBanners(agentB, A.ids.project, 1)).status).toBe(404);

    const agent = await loginAs(A.email);
    const added = await addBanners(agent, A.ids.project, 1);
    const [banner] = added.body.data.banners as Img[];
    expect(
      (await agentB.delete(`${API}/client/projects/${A.ids.project}/banners/${banner!._id}`)).status,
    ).toBe(404);
    expect(
      (await agentB.post(`${API}/client/projects/${A.ids.project}/banners/${banner!._id}/cover`)).status,
    ).toBe(404);

    await agent.post(`${API}/client/projects/${A.ids.project}/banners/${banner!._id}/cover`);
    const log = await agent.get(`${API}/client/audit-events?action=project.`);
    const actions = (log.body.data as { action: string }[]).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["project.banners_added", "project.cover_changed"]));
  });
});
