/**
 * Test fixtures. Tests may import models directly (see docs/conventions.md →
 * "Exceptions") to arrange data without going through the API.
 */
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose, { Types } from "mongoose";
import request from "supertest";

import { createApp } from "@/app";
import { Message } from "@/modules/portfolio/messages/message.model";
import { PortfolioProfile } from "@/modules/portfolio/profile/profile.model";
import { Project } from "@/modules/portfolio/projects/project.model";
import { Skill } from "@/modules/portfolio/skills/skill.model";
import { SoftwareApplication } from "@/modules/portfolio/software-applications/software-application.model";
import { Timeline } from "@/modules/portfolio/timelines/timeline.model";
import { TENANT_STATUS, tenantKeyService, type TenantStatus } from "@/modules/tenants";
import { Tenant } from "@/modules/tenants/tenant.model";
import { User } from "@/modules/users/user.model";
import { ROLES } from "@/shared/rbac";

let mongo: MongoMemoryServer | undefined;

export const app = createApp();
export const API = "/api/v1";
export const PASSWORD = "Str0ngPassw0rd!";

export const startDb = async (): Promise<void> => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri(), { dbName: "portfolio_test" });
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
};

export const stopDb = async (): Promise<void> => {
  await mongoose.disconnect();
  await mongo?.stop();
};

export const clearDb = async (): Promise<void> => {
  tenantKeyService.clearCache();
  const collections = await mongoose.connection.db!.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
};

const media = (tenantId: Types.ObjectId, kind: string) => ({
  public_id: `tenants/${String(tenantId)}/${kind}/seed-${String(new Types.ObjectId())}`,
  url: "https://cdn.test/x.png",
});

export interface TenantFixture {
  tenantId: string;
  email: string;
  key: string;
  ids: {
    project: string;
    draftProject: string;
    skill: string;
    timeline: string;
    app: string;
    message: string;
  };
  slugs: { project: string; draftProject: string };
}

/** A tenant with a Client Admin, profile, key and one record of every content type. */
export const makeTenant = async (
  name: string,
  opts: { status?: TenantStatus; publicAccessEnabled?: boolean } = {},
): Promise<TenantFixture> => {
  const tenant = await Tenant.create({
    name,
    slug: name.toLowerCase(),
    status: opts.status ?? TENANT_STATUS.ACTIVE,
    publicAccessEnabled: opts.publicAccessEnabled ?? true,
  });
  const tenantId = tenant._id;
  const email = `${name.toLowerCase()}@example.com`;
  await User.create({
    fullName: `${name} Admin`,
    email,
    password: PASSWORD,
    role: ROLES.CLIENT_ADMIN,
    tenantId,
  });
  await PortfolioProfile.create({
    tenantId,
    fullName: `${name} Person`,
    aboutMe: `About ${name}`,
    contactEmail: `contact@${name.toLowerCase()}.test`,
    phone: "+1 555 0100",
  });

  const project = await Project.create({
    tenantId,
    title: `${name} Project`,
    slug: "shared-slug", // same slug in every tenant: slugs are per-tenant
    description: "A published project description",
    gitRepoLink: "https://github.com/x/y",
    technologies: "TS",
    stack: "MERN",
    deployed: "Yes",
    status: "published",
    projectBanner: media(tenantId, "projects"),
  });
  const draftProject = await Project.create({
    tenantId,
    title: `${name} Draft`,
    slug: "draft-project",
    description: "An unpublished project description",
    gitRepoLink: "https://github.com/x/z",
    technologies: "TS",
    stack: "MERN",
    deployed: "No",
    status: "draft",
    projectBanner: media(tenantId, "projects"),
  });
  const skill = await Skill.create({
    tenantId,
    title: `${name} Skill`,
    proficiency: 50,
    status: "published",
    svg: media(tenantId, "skills"),
  });
  const timeline = await Timeline.create({
    tenantId,
    title: `${name} Job`,
    description: "Did things",
    status: "published",
    timeline: { from: "2020" },
  });
  const appDoc = await SoftwareApplication.create({
    tenantId,
    name: `${name} App`,
    status: "published",
    svg: media(tenantId, "software-applications"),
  });
  const message = await Message.create({
    tenantId,
    senderName: "Visitor",
    subject: `To ${name}`,
    message: "Hello there",
  });
  const { token } = await tenantKeyService.issue(String(tenantId));

  return {
    tenantId: String(tenantId),
    email,
    key: token,
    ids: {
      project: String(project._id),
      draftProject: String(draftProject._id),
      skill: String(skill._id),
      timeline: String(timeline._id),
      app: String(appDoc._id),
      message: String(message._id),
    },
    slugs: { project: "shared-slug", draftProject: "draft-project" },
  };
};

/** Logged-in supertest agent (cookie session). */
export const loginAs = async (email: string, password = PASSWORD) => {
  const agent = request.agent(app);
  const res = await agent.post(`${API}/auth/login`).send({ email, password });
  if (res.status !== 200) {
    throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return agent;
};

export const makeSuperAdmin = async () => {
  await User.create({
    fullName: "Ops",
    email: "ops@example.com",
    password: PASSWORD,
    role: ROLES.SUPER_ADMIN,
  });
  return loginAs("ops@example.com");
};

/** 1×1 transparent PNG. */
export const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex",
);
