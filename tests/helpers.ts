import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose, { Types } from "mongoose";
import request from "supertest";
import { createApp } from "../src/app";
import { CONTENT_STATUS, TENANT_STATUS, TenantStatus } from "../src/constants/lifecycle";
import { ROLES } from "../src/constants/roles";
import { Message } from "../src/modules/message/message.model";
import { PortfolioProfile } from "../src/modules/portfolioProfile/portfolioProfile.model";
import { Project } from "../src/modules/project/project.model";
import { Skill } from "../src/modules/skill/skill.model";
import { SoftwareApplication } from "../src/modules/softwareApplication/softwareApplication.model";
import { Tenant } from "../src/modules/tenant/tenant.model";
import { tenantKeyService } from "../src/modules/tenantKey/tenantKey.service";
import { Timeline } from "../src/modules/timeline/timeline.model";
import { User } from "../src/modules/user/user.model";

let mongo: MongoMemoryServer;

export const app = createApp();
export const API = "/api/v1";
export const PASSWORD = "Str0ngPassw0rd!";

export const startDb = async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri(), { dbName: "portfolio_test" });
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
};

export const stopDb = async () => {
  await mongoose.disconnect();
  await mongo?.stop();
};

export const clearDb = async () => {
  tenantKeyService.clearCache();
  const cols = await mongoose.connection.db!.collections();
  await Promise.all(cols.map((c) => c.deleteMany({})));
};

const media = (tenantId: Types.ObjectId, kind: string) => ({
  public_id: `tenants/${tenantId}/${kind}/seed-${new Types.ObjectId()}`,
  url: "https://cdn.test/x.png",
});

export interface TenantFixture {
  tenantId: string;
  email: string;
  key: string;
  ids: { project: string; draftProject: string; skill: string; timeline: string; app: string; message: string };
  slugs: { project: string; draftProject: string };
}

/** A tenant with a client admin, profile, key and one record of every content type. */
export const makeTenant = async (
  name: string,
  opts: { status?: TenantStatus; publicAccessEnabled?: boolean } = {}
): Promise<TenantFixture> => {
  const tenant = await Tenant.create({
    name,
    slug: name.toLowerCase(),
    status: opts.status ?? TENANT_STATUS.ACTIVE,
    publicAccessEnabled: opts.publicAccessEnabled ?? true,
  });
  const tenantId = tenant._id;
  const email = `${name.toLowerCase()}@example.com`;
  await User.create({ fullName: `${name} Admin`, email, password: PASSWORD, role: ROLES.CLIENT_ADMIN, tenantId });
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
    status: CONTENT_STATUS.PUBLISHED,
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
    status: CONTENT_STATUS.DRAFT,
    projectBanner: media(tenantId, "projects"),
  });
  const skill = await Skill.create({ tenantId, title: `${name} Skill`, proficiency: 50, status: "published", svg: media(tenantId, "skills") });
  const timeline = await Timeline.create({ tenantId, title: `${name} Job`, description: "Did things", status: "published", timeline: { from: "2020" } });
  const appDoc = await SoftwareApplication.create({ tenantId, name: `${name} App`, status: "published", svg: media(tenantId, "software-applications") });
  const message = await Message.create({ tenantId, senderName: "Visitor", subject: `To ${name}`, message: "Hello there" });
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
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
};

export const makeSuperAdmin = async () => {
  await User.create({ fullName: "Ops", email: "ops@example.com", password: PASSWORD, role: ROLES.SUPER_ADMIN });
  return loginAs("ops@example.com");
};

export const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex"
);
