/**
 * Local development data: one demo tenant with a complete, realistic
 * portfolio (a fictional engineer with 20+ years of experience), a Client
 * Admin, a Super Admin and a publishable key.
 *
 *   npm run db:seed            # create (no-op if it already exists)
 *   npm run db:seed -- --reset # delete the demo tenant's data and recreate
 *   npm run db:seed -- --wipe  # empty the WHOLE database, then create
 *
 * Refuses to run in production, and against any non-local MongoDB unless
 * --allow-remote is passed (--wipe never runs remotely). Data-level tooling may use models directly
 * (see docs/conventions.md → "Exceptions"). All people, companies and links
 * here are fictional demo content.
 */
import mongoose, { type Types } from "mongoose";

import { runScript } from "@/cli/run-script";
import { CodingPlatform } from "@/modules/portfolio/coding-platforms/coding-platform.model";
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

import { assertDevSeedTarget } from "./seed-guard";

const DEMO_SLUG = "demo";
const CLIENT_EMAIL = "client@demo.local";
const ADMIN_EMAIL = "admin@demo.local";
const DEV_PASSWORD = "DemoPassw0rd!";

/** Stable stock photos (same image for the same seed every run). */
const photo = (seed: string, w = 1200, h = 800) => ({
  public_id: `seed/photo-${seed}`,
  url: `https://picsum.photos/seed/${encodeURIComponent(seed)}/${w}/${h}`,
});
/** Real technology logos from the Devicon CDN. */
const devicon = (label: string, path: string) => ({
  public_id: `seed/icon-${label}`,
  url: `https://cdn.jsdelivr.net/gh/devicons/devicon/icons/${path}.svg`,
});
/** Brand logos from the Simple Icons CDN. */
const brand = (slug: string) => ({
  public_id: `seed/brand-${slug}`,
  url: `https://cdn.simpleicons.org/${slug}`,
});

const paragraphs = (...parts: string[]) => parts.join("\n\n");

runScript(
  async (args) => {
    if (args.wipe === true) {
      await mongoose.connection.dropDatabase();
      // Scripts run without autoIndex; rebuild unique indexes before inserting anything.
      await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
      console.log("🧹  Dropped every collection in the database.");
    }

    const existing = await Tenant.findOne({ slug: DEMO_SLUG }).lean().exec();
    if (existing && args.reset !== true) {
      console.log(`ℹ️  Demo tenant already exists (id ${String(existing._id)}). Use --reset to recreate.`);
      return;
    }
    if (existing) {
      const tenantId = existing._id;
      await Promise.all(
        [Project, Skill, Timeline, SoftwareApplication, CodingPlatform, Message, PortfolioProfile].map((m) =>
          (m as typeof Project).deleteMany({ tenantId }).exec(),
        ),
      );
      await TenantKey.deleteMany({ tenantId }).exec();
      await User.deleteMany({ email: { $in: [CLIENT_EMAIL, ADMIN_EMAIL] } }).exec();
      await Tenant.deleteOne({ _id: tenantId }).exec();
      console.log("🧹  Removed previous demo data.");
    }

    const tenant = await Tenant.create({
      name: "Arjun Mehta Portfolio",
      slug: DEMO_SLUG,
      status: TENANT_STATUS.ACTIVE,
      publicAccessEnabled: true,
      onboardingStatus: "completed",
      activatedAt: new Date(),
    });
    const tenantId: Types.ObjectId = tenant._id;

    const client = await User.create({
      fullName: "Arjun Mehta",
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

    // ── Profile ────────────────────────────────────────────────────────────
    await PortfolioProfile.create({
      tenantId,
      fullName: "Arjun Mehta",
      headline: "Principal Software Engineer, Distributed Systems Architect, Engineering Leader",
      titles: [
        "Principal Software Engineer",
        "Distributed Systems Architect",
        "Engineering Leader & Mentor",
        "Cloud & Platform Specialist",
      ],
      aboutMe: paragraphs(
        "I've been building software professionally since 2003, starting with C++ and Java on telecom billing systems and growing into designing large-scale distributed platforms. Today I'm a Principal Engineer at Helix Payments, where I lead the architecture of a payments platform that processes more than 40 million transactions a day across 14 countries.",
        "Over two decades I've worn many hats: individual contributor, tech lead, engineering manager of a 25-person organisation, and architect. I've taken monoliths apart into services, moved data centres to the cloud, and been on call for the outages that taught me why boring, observable systems win.",
        "What I care about most is building teams that ship reliable software without burning out. I mentor senior engineers, write design docs people actually read, and still spend a good part of every week in the code. I'm open to principal, staff-plus and architecture roles, as well as selective advisory work.",
      ),
      contactEmail: "arjun.mehta@demo.local",
      phone: "+91 98201 45763",
      showContactDetails: true,
      avatar: { public_id: "seed/avatar", url: "https://i.pravatar.cc/600?img=12" },
      resume: {
        public_id: "seed/resume",
        url: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      },
      portfolioURL: "https://arjunmehta.dev",
      githubURL: "https://github.com/arjunmehta-demo",
      linkedInURL: "https://www.linkedin.com/in/arjunmehta-demo",
      twitterURL: "https://twitter.com/arjunmehta_dev",
      seo: {},
    });

    const published = { tenantId, status: "published" as const, publishedAt: new Date() };

    // ── Experience & education (2003 → today) ──────────────────────────────
    await Timeline.create(
      [
        {
          kind: "experience",
          title: "Principal Software Engineer",
          organization: "Helix Payments",
          organizationUrl: "https://helixpayments.example",
          timeline: { from: "2019", to: "Present" },
          description:
            "Lead architect for the core payments platform (40M+ transactions/day, 99.99% availability).\nDesigned the event-driven ledger on Kafka that replaced nightly batch reconciliation.\nCut infrastructure spend by 32% through right-sizing and a move to Kubernetes on AWS.\nMentor 8 senior and staff engineers; chair the architecture review board.",
        },
        {
          kind: "experience",
          title: "Engineering Manager, Platform",
          organization: "Cobalt Logistics",
          organizationUrl: "https://cobaltlogistics.example",
          timeline: { from: "2014", to: "2019" },
          description:
            "Grew the platform group from 6 to 25 engineers across 4 teams.\nLed the migration of a 1.2M-line Java monolith to 60+ services with zero customer-facing downtime.\nIntroduced SLOs, blameless post-mortems and on-call rotations; incidents dropped by 45% in a year.",
        },
        {
          kind: "experience",
          title: "Senior Software Engineer",
          organization: "Northwind Systems",
          organizationUrl: "https://northwind.example",
          timeline: { from: "2009", to: "2014" },
          description:
            "Tech lead for the fleet-tracking product used by 3,000+ businesses.\nBuilt the real-time GPS ingestion pipeline handling 50k events per second.\nMoved deployments from quarterly releases to weekly with CI/CD on Jenkins.",
        },
        {
          kind: "experience",
          title: "Software Engineer",
          organization: "Brightline Telecom",
          organizationUrl: "https://brightline.example",
          timeline: { from: "2006", to: "2009" },
          description:
            "Developed rating and billing modules in Java EE for 8 million prepaid subscribers.\nOptimised Oracle PL/SQL batch jobs, reducing the nightly billing run from 7 hours to 2.",
        },
        {
          kind: "experience",
          title: "Junior Developer",
          organization: "Keystone Software Services",
          timeline: { from: "2003", to: "2006" },
          description:
            "Built desktop and web applications for banking and insurance clients in C++, VB.NET and ASP.\nFirst exposure to production support, customer sites and the value of good logging.",
        },
        {
          kind: "education",
          title: "M.Tech, Software Systems",
          organization: "Institute of Technology & Science (part-time)",
          timeline: { from: "2010", to: "2012" },
          description:
            "Specialised in distributed computing. Thesis on consistency trade-offs in replicated databases.",
        },
        {
          kind: "education",
          title: "B.E., Computer Engineering",
          organization: "University College of Engineering",
          timeline: { from: "1999", to: "2003" },
          description:
            "First class with distinction. Final-year project: a peer-to-peer file sharing client in C.",
        },
      ].map((entry, i) => ({ ...published, ...entry, sortOrder: i })),
    );

    // ── Projects ───────────────────────────────────────────────────────────
    const PROJECTS = [
      {
        title: "Real-Time Payments Ledger",
        stack: "Full Stack",
        deployed: "Yes" as const,
        technologies: "Java, Kafka, PostgreSQL, Kubernetes, gRPC, Grafana",
        description: paragraphs(
          "An event-sourced, double-entry ledger that records every money movement at Helix Payments in real time, replacing a nightly batch reconciliation that often finished late and left finance teams waiting.",
          "Every transaction is written as an immutable event to Kafka and projected into PostgreSQL read models. Idempotency keys and exactly-once processing guarantee that retries never create duplicate entries, and balances are always derivable from the event history.",
          "The ledger now handles 40M+ events a day at a p99 write latency under 25 ms, and reconciliation discrepancies fell from hundreds a week to almost zero.",
        ),
      },
      {
        title: "Fleet Tracking Platform",
        stack: "Full Stack",
        deployed: "Yes" as const,
        technologies: "Node.js, TypeScript, React, Redis, TimescaleDB, Leaflet",
        description: paragraphs(
          "A live map and analytics product that lets logistics companies track vehicles, drivers and deliveries in real time.",
          "GPS devices stream positions over MQTT into an ingestion service that batches writes into TimescaleDB. Redis keeps the latest position of every vehicle for instant map updates over WebSockets, while historical routes and idle-time reports are computed from the time-series store.",
          "The platform serves more than 3,000 businesses and sustains 50k location events per second at peak.",
        ),
      },
      {
        title: "Monolith to Microservices Migration",
        stack: "Full Stack",
        deployed: "Yes" as const,
        technologies: "Java, Spring Boot, Docker, Kubernetes, Istio, Terraform",
        description: paragraphs(
          "A three-year programme to break up a 1.2-million-line Java monolith at Cobalt Logistics into independently deployable services.",
          "We used the strangler-fig pattern: new features were built as services from day one, while existing modules were carved out behind an API gateway one bounded context at a time. Contract tests and a shared observability stack kept 60+ services understandable.",
          "Deployment frequency went from once a month to dozens of times a day, with zero customer-facing downtime during the migration.",
        ),
      },
      {
        title: "Internal Developer Portal",
        stack: "MERN",
        deployed: "Yes" as const,
        technologies: "React, Node.js, Express, MongoDB, GitHub API, Backstage",
        description: paragraphs(
          "A self-service portal where engineers create a new production-ready service in minutes instead of days.",
          "Templates scaffold repositories with CI pipelines, dashboards, alerts and on-call ownership already wired up. A service catalogue shows owners, dependencies, SLOs and recent deploys for every service in one place.",
          "Time to first deploy for a new service dropped from about two weeks to under one hour.",
        ),
      },
      {
        title: "Fraud Detection Service",
        stack: "Full Stack",
        deployed: "Yes" as const,
        technologies: "Python, FastAPI, Redis, Kafka, scikit-learn",
        description: paragraphs(
          "A low-latency scoring service that flags suspicious card payments before they are authorised.",
          "Features such as velocity, device fingerprint and merchant history are computed in streaming jobs and cached in Redis. A gradient-boosted model scores each payment in under 15 ms, with a rules engine for analysts to react to new fraud patterns without a deploy.",
          "Chargebacks fell by 28% in the first six months while false declines stayed flat.",
        ),
      },
      {
        title: "Observability Stack",
        stack: "Full Stack",
        deployed: "Yes" as const,
        technologies: "OpenTelemetry, Prometheus, Grafana, Loki, Go",
        description: paragraphs(
          "A company-wide metrics, logging and tracing platform built on open standards.",
          "Services emit OpenTelemetry traces and metrics through a shared library; Prometheus, Loki and Tempo store them, and Grafana dashboards are generated per service from templates. SLO burn-rate alerts replaced hundreds of noisy threshold alerts.",
          "Mean time to detect incidents dropped from 18 minutes to under 4.",
        ),
      },
      {
        title: "Open-Source Rate Limiter",
        stack: "Full Stack",
        deployed: "No" as const,
        technologies: "Go, Redis, Lua",
        description: paragraphs(
          "A small, well-tested Go library for distributed rate limiting using Redis and atomic Lua scripts.",
          "It supports token bucket and sliding window algorithms, works across many application instances, and degrades gracefully when Redis is unavailable. Written as a weekend project, it is now used by a handful of companies in production.",
        ),
      },
      {
        title: "Engineering Blog & Talks",
        stack: "React.JS",
        deployed: "Yes" as const,
        technologies: "Next.js, MDX, Tailwind CSS, Vercel",
        description: paragraphs(
          "A personal site with long-form articles on distributed systems, incident reviews and engineering leadership.",
          "Posts are written in MDX with interactive diagrams, and the site is statically generated for fast loads. It also collects slides and recordings from conference talks given over the years.",
        ),
      },
    ];
    const SCREENS = ["overview", "dashboard", "detail", "architecture"];
    await Project.create([
      ...PROJECTS.map((p, i) => {
        const slug = p.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "");
        return {
          ...published,
          ...p,
          slug,
          gitRepoLink: `https://github.com/arjunmehta-demo/${slug}`,
          ...(p.deployed === "Yes" && { projectLink: `https://${slug}.demo.example` }),
          sortOrder: i,
          projectBanner: photo(`${slug}-banner`),
          gallery: SCREENS.slice(0, 2 + (i % 3)).map((screen) => photo(`${slug}-${screen}`)),
        };
      }),
      {
        tenantId,
        status: "draft",
        title: "Payments SDK v3 (in progress)",
        slug: "payments-sdk-v3",
        description: "A draft: visible in the dashboard, never on the public portfolio.",
        gitRepoLink: "https://github.com/arjunmehta-demo/payments-sdk",
        technologies: "TypeScript, Kotlin, Swift",
        stack: "Full Stack",
        deployed: "No",
        projectBanner: photo("payments-sdk-banner"),
      },
    ]);

    // ── Skills ─────────────────────────────────────────────────────────────
    const SKILLS = [
      ["Java", "java/java-original", 95],
      ["Go", "go/go-original", 85],
      ["TypeScript", "typescript/typescript-original", 88],
      ["Node.js", "nodejs/nodejs-original", 88],
      ["Python", "python/python-original", 80],
      ["Spring Boot", "spring/spring-original", 90],
      ["React", "react/react-original", 78],
      ["PostgreSQL", "postgresql/postgresql-original", 90],
      ["MongoDB", "mongodb/mongodb-original", 82],
      ["Redis", "redis/redis-original", 88],
      ["Apache Kafka", "apachekafka/apachekafka-original", 92],
      ["Kubernetes", "kubernetes/kubernetes-original", 87],
      ["AWS", "amazonwebservices/amazonwebservices-original", 90],
      ["Terraform", "terraform/terraform-original", 80],
    ] as const;
    await Skill.create(
      SKILLS.map(([title, icon, proficiency], i) => ({
        ...published,
        title,
        proficiency,
        sortOrder: i,
        svg: devicon(title, icon),
      })),
    );

    // ── Tools ──────────────────────────────────────────────────────────────
    const TOOLS = [
      ["IntelliJ IDEA", "intellij/intellij-original"],
      ["VS Code", "vscode/vscode-original"],
      ["Git", "git/git-original"],
      ["Docker", "docker/docker-original"],
      ["Grafana", "grafana/grafana-original"],
      ["Prometheus", "prometheus/prometheus-original"],
      ["Postman", "postman/postman-original"],
      ["Jira", "jira/jira-original"],
      ["Confluence", "confluence/confluence-original"],
      ["Linux", "linux/linux-original"],
    ] as const;
    await SoftwareApplication.create(
      TOOLS.map(([name, icon], i) => ({ ...published, name, sortOrder: i, svg: devicon(name, icon) })),
    );

    // ── Coding platforms ───────────────────────────────────────────────────
    const PLATFORMS = [
      {
        name: "LeetCode",
        slug: "leetcode",
        profileUrl: "https://leetcode.com/u/arjunmehta-demo/",
        highlight: "850+ problems solved",
        description:
          "Regular weekly contests; top 5% contest rating. Mostly graphs, DP and system-level problems.",
      },
      {
        name: "Codeforces",
        slug: "codeforces",
        profileUrl: "https://codeforces.com/profile/arjunmehta-demo",
        highlight: "400+ problems solved",
        description: "Expert rating at peak. I use it to keep algorithmic thinking sharp.",
      },
      {
        name: "HackerRank",
        slug: "hackerrank",
        profileUrl: "https://www.hackerrank.com/profile/arjunmehta-demo",
        highlight: "300+ problems solved",
        description: "Gold badges in Java, SQL and Problem Solving.",
      },
      {
        name: "GeeksforGeeks",
        slug: "geeksforgeeks",
        profileUrl: "https://www.geeksforgeeks.org/user/arjunmehta-demo/",
        highlight: "250+ problems solved",
        description: "Practice and occasional articles on data structures and system design.",
      },
    ];
    await CodingPlatform.create(
      PLATFORMS.map(({ slug, ...p }, i) => ({ ...published, ...p, sortOrder: i, icon: brand(slug) })),
    );

    // ── Inbox ──────────────────────────────────────────────────────────────
    await Message.create([
      {
        tenantId,
        senderName: "Priya Raman",
        senderEmail: "priya.raman@talentbridge.example",
        subject: "Job opportunity",
        message:
          "Hi Arjun, I'm hiring a Distinguished Engineer for a fintech scale-up in Bengaluru. Your work on event-driven ledgers is exactly what the team needs. Would you be open to a 30-minute call next week?",
      },
      {
        tenantId,
        senderName: "Daniel Okafor",
        senderEmail: "daniel@shiplane.example",
        subject: "Freelance project enquiry",
        message:
          "We're a 40-person logistics startup and our Node.js monolith is starting to creak. Could you do a two-week architecture review and help us plan the next 12 months? Happy to discuss rates.",
      },
      {
        tenantId,
        senderName: "Meera Iyer",
        senderEmail: "meera.iyer@devconf.example",
        subject: "Speaking invitation: DevConf 2027",
        message:
          "We loved your talk on observability at last year's meetup. Would you consider a 40-minute session at DevConf in March 2027? Travel and accommodation are covered.",
      },
      {
        tenantId,
        senderName: "Rohit Sharma",
        senderEmail: "rohit.s@demo-mail.example",
        subject: "Thanks for the rate limiter library",
        message:
          "Just wanted to say thanks: we use your Go rate limiter in production and it has been rock solid.",
        isRead: true,
      },
      {
        tenantId,
        senderName: "Ananya Gupta",
        subject: "Mentorship",
        message:
          "I'm a backend engineer with 4 years of experience trying to grow into a staff role. Do you offer mentorship sessions?",
        isRead: true,
      },
    ]);

    const { token } = await tenantKeyService.issue(String(tenantId));

    console.log("\n✅  Demo data created\n");
    console.log(`   Tenant           demo (${String(tenantId)})`);
    console.log(`   Client Admin     ${CLIENT_EMAIL} / ${DEV_PASSWORD}`);
    console.log(`   Super Admin      ${ADMIN_EMAIL} / ${DEV_PASSWORD}`);
    console.log(`   Publishable key  ${token}`);
    console.log(
      `\n   For the current (legacy) frontend, add to .env:  LEGACY_PUBLIC_TENANT_ID=${String(tenantId)}\n`,
    );
  },
  { guard: assertDevSeedTarget },
);
