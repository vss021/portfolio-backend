/**
 * Local development data: one demo tenant with content, a Client Admin, a
 * Super Admin and a publishable key.
 *
 *   npm run db:seed            # create (no-op if it already exists)
 *   npm run db:seed -- --reset # delete the demo tenant's data and recreate
 *
 * Refuses to run in production. Data-level tooling may use models directly
 * (see docs/conventions.md → "Exceptions").
 */
import { type Types } from "mongoose";

import { runScript } from "@/cli/run-script";
import { env } from "@/config/env";
import { Message } from "@/modules/portfolio/messages/message.model";
import { PortfolioProfile } from "@/modules/portfolio/profile/profile.model";
import { Project } from "@/modules/portfolio/projects/project.model";
import { Skill } from "@/modules/portfolio/skills/skill.model";
import { SoftwareApplication } from "@/modules/portfolio/software-applications/software-application.model";
import { Timeline } from "@/modules/portfolio/timelines/timeline.model";
import { TENANT_STATUS, tenantKeyService } from "@/modules/tenants";
import { TenantKey } from "@/modules/tenants/keys/tenant-key.model";
import { Tenant } from "@/modules/tenants/tenant.model";
import { User } from "@/modules/users/user.model";
import { ROLES } from "@/shared/rbac";

const DEMO_SLUG = "demo";
const CLIENT_EMAIL = "client@demo.local";
const ADMIN_EMAIL = "admin@demo.local";
const DEV_PASSWORD = "DemoPassw0rd!";

const image = (label: string) => ({
  public_id: `seed/${label}`,
  url: `https://placehold.co/600x400?text=${encodeURIComponent(label)}`,
});

runScript(async (args) => {
  if (env.isProduction) throw new Error("Refusing to seed a production database.");

  const existing = await Tenant.findOne({ slug: DEMO_SLUG }).lean().exec();
  if (existing && args.reset !== true) {
    console.log(`ℹ️  Demo tenant already exists (id ${String(existing._id)}). Use --reset to recreate.`);
    return;
  }
  if (existing) {
    const tenantId = existing._id;
    await Promise.all(
      [Project, Skill, Timeline, SoftwareApplication, Message, PortfolioProfile].map((m) =>
        (m as typeof Project).deleteMany({ tenantId }).exec(),
      ),
    );
    await TenantKey.deleteMany({ tenantId }).exec();
    await User.deleteMany({ email: { $in: [CLIENT_EMAIL, ADMIN_EMAIL] } }).exec();
    await Tenant.deleteOne({ _id: tenantId }).exec();
    console.log("🧹  Removed previous demo data.");
  }

  const tenant = await Tenant.create({
    name: "Demo Portfolio",
    slug: DEMO_SLUG,
    status: TENANT_STATUS.ACTIVE,
    publicAccessEnabled: true,
    onboardingStatus: "completed",
    activatedAt: new Date(),
  });
  const tenantId: Types.ObjectId = tenant._id;

  const client = await User.create({
    fullName: "Demo Client",
    email: CLIENT_EMAIL,
    password: DEV_PASSWORD,
    role: ROLES.CLIENT_ADMIN,
    tenantId,
  });
  tenant.primaryAdminUserId = client._id;
  await tenant.save();
  await User.create({
    fullName: "Platform Admin",
    email: ADMIN_EMAIL,
    password: DEV_PASSWORD,
    role: ROLES.SUPER_ADMIN,
  });

  await PortfolioProfile.create({
    tenantId,
    fullName: "Demo Developer",
    headline: "Full-stack developer",
    aboutMe: "I build reliable web applications with TypeScript, React and MongoDB.",
    contactEmail: "hello@demo.local",
    avatar: image("avatar"),
    resume: image("resume"),
    portfolioURL: "https://example.com",
    githubURL: "https://github.com/example",
    linkedInURL: "https://linkedin.com/in/example",
  });

  const published = { tenantId, status: "published" as const, publishedAt: new Date() };
  await Project.create([
    {
      ...published,
      title: "Portfolio Platform",
      slug: "portfolio-platform",
      description: "A multi-tenant portfolio service with a public API and admin dashboards.",
      gitRepoLink: "https://github.com/example/portfolio-platform",
      projectLink: "https://example.com",
      technologies: "TypeScript, Express, MongoDB, React",
      stack: "MERN",
      deployed: "Yes",
      sortOrder: 0,
      projectBanner: image("portfolio-platform"),
    },
    {
      ...published,
      title: "Task Tracker",
      slug: "task-tracker",
      description: "A kanban-style task tracker with drag and drop and offline support.",
      gitRepoLink: "https://github.com/example/task-tracker",
      technologies: "React, IndexedDB",
      stack: "React.JS",
      deployed: "No",
      sortOrder: 1,
      projectBanner: image("task-tracker"),
    },
    {
      tenantId,
      status: "draft",
      title: "Secret Side Project",
      slug: "secret-side-project",
      description: "A draft: visible in the dashboard, never on the public portfolio.",
      gitRepoLink: "https://github.com/example/secret",
      technologies: "Go",
      stack: "Full Stack",
      deployed: "No",
      projectBanner: image("draft"),
    },
  ]);
  await Skill.create(
    ["TypeScript", "React", "Node.js", "MongoDB"].map((title, i) => ({
      ...published,
      title,
      proficiency: 90 - i * 10,
      sortOrder: i,
      svg: image(title),
    })),
  );
  await Timeline.create([
    {
      ...published,
      kind: "experience",
      title: "Senior Developer",
      organization: "Acme",
      organizationUrl: "https://acme.example",
      description: "Led the platform team.",
      timeline: { from: "2023", to: "Present" },
    },
    {
      ...published,
      kind: "education",
      title: "B.Tech Computer Science",
      organization: "State Institute of Technology",
      organizationUrl: "https://university.example",
      description: "Graduated with honours.",
      timeline: { from: "2017", to: "2021" },
    },
  ]);
  await SoftwareApplication.create(
    ["VS Code", "Postman", "Docker"].map((name, i) => ({
      ...published,
      name,
      sortOrder: i,
      svg: image(name),
    })),
  );
  await Message.create({
    tenantId,
    senderName: "Alex Visitor",
    subject: "Hello!",
    message: "Loved your portfolio.",
  });

  const { token } = await tenantKeyService.issue(String(tenantId));

  console.log("\n✅  Demo data created\n");
  console.log(`   Tenant           demo (${String(tenantId)})`);
  console.log(`   Client Admin     ${CLIENT_EMAIL} / ${DEV_PASSWORD}`);
  console.log(`   Super Admin      ${ADMIN_EMAIL} / ${DEV_PASSWORD}`);
  console.log(`   Publishable key  ${token}`);
  console.log(
    `\n   For the current (legacy) frontend, add to .env:  LEGACY_PUBLIC_TENANT_ID=${String(tenantId)}\n`,
  );
});
