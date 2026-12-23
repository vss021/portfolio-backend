/**
 * Production data: Vijay Singh Saud's real portfolio as a tenant, its Client
 * Admin, a Super Admin and a publishable key. Content follows the resume
 * (Backend Developer, Dec 2026); images reuse the existing Cloudinary uploads.
 *
 *   npm run db:seed:prod -- --confirm                 # create (no-op if the tenant exists)
 *   npm run db:seed:prod -- --confirm --reset         # delete this tenant's data and recreate it
 *   npm run db:seed:prod -- --confirm --purge-legacy  # also delete pre-tenancy records (no tenantId)
 *
 * --confirm is always required. Account emails and the contact phone are
 * NOT stored in the repository; pass them as flags or environment variables:
 *   --client-email      / SEED_CLIENT_ADMIN_EMAIL   (required; also the public contact email)
 *   --super-admin-email / SEED_SUPER_ADMIN_EMAIL    (required)
 *   --phone             / SEED_CONTACT_PHONE        (optional)
 *
 * Passwords are generated on each create and printed once; change them after
 * the first sign-in. Back up the database before --reset or --purge-legacy.
 * Data-level tooling may use models directly (see docs/conventions.md → "Exceptions").
 */
import crypto from "crypto";
import { type Types } from "mongoose";

import { type CliArgs, runScript, stringArg } from "@/cli/run-script";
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
import { ROLE_VALUES, ROLES } from "@/shared/rbac";
import { email as emailSchema } from "@/shared/validation";

import { assertProductionSeedConfirmed } from "./seed-guard";

const TENANT_SLUG = "vijay-singh-saud";

/** Personal contact details come from flags or env, never from source control. */
const readContacts = (args: CliArgs) => {
  const required = (flag: string, envName: string) => {
    const value = stringArg(args, flag) ?? process.env[envName];
    const parsed = emailSchema.safeParse(value);
    if (!parsed.success) throw new Error(`Provide a valid --${flag} or ${envName}.`);
    return parsed.data;
  };
  const clientEmail = required("client-email", "SEED_CLIENT_ADMIN_EMAIL");
  const superAdminEmail = required("super-admin-email", "SEED_SUPER_ADMIN_EMAIL");
  if (clientEmail === superAdminEmail) {
    throw new Error("The Client Admin and Super Admin need different emails (emails are globally unique).");
  }
  const phone = (stringArg(args, "phone") ?? process.env.SEED_CONTACT_PHONE)?.trim() || undefined;
  return { clientEmail, superAdminEmail, phone };
};

const PORTFOLIO_MODELS = [
  Project,
  Skill,
  Timeline,
  SoftwareApplication,
  CodingPlatform,
  Message,
  PortfolioProfile,
];

/** Existing uploads in the "vijays" Cloudinary account. */
const cloudinary = (folder: string, id: string, version: string, ext = "png") => ({
  public_id: `${folder}/${id}`,
  url: `https://res.cloudinary.com/vijays/image/upload/${version}/${encodeURIComponent(folder)}/${id}.${ext}`,
});
const projectImage = (id: string, version: string) => cloudinary("PORTFOLIO PROJECT IMAGES", id, version);
/** Technology logos from the Devicon CDN (every path checked to return 200). */
const devicon = (label: string, path: string) => ({
  public_id: `seed/icon-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  url: `https://cdn.jsdelivr.net/gh/devicons/devicon/icons/${path}.svg`,
});
/** Brand logos from the Simple Icons CDN. */
const brand = (slug: string) => ({
  public_id: `seed/brand-${slug}`,
  url: `https://cdn.simpleicons.org/${slug}`,
});

const paragraphs = (...parts: string[]) => parts.join("\n\n");
const lines = (...parts: string[]) => parts.join("\n");
const slugify = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
/** 20 random characters with guaranteed upper, lower, digit and symbol. */
const generatePassword = () => `${crypto.randomBytes(15).toString("base64url")}aZ9!`;

runScript(
  async (args) => {
    const {
      clientEmail: CLIENT_EMAIL,
      superAdminEmail: SUPER_ADMIN_EMAIL,
      phone: CONTACT_PHONE,
    } = readContacts(args);

    if (args["purge-legacy"] === true) {
      // Cross-tenant by design, so the native driver (no tenant-scope guard), as for migrations.
      const results = await Promise.all(
        PORTFOLIO_MODELS.map((m) => m.collection.deleteMany({ tenantId: { $exists: false } })),
      );
      const legacyUsers = await User.collection.deleteMany({ role: { $nin: [...ROLE_VALUES] } });
      const removed = results.reduce((sum, r) => sum + r.deletedCount, 0);
      console.log(`🧹  Removed ${removed} pre-tenancy records and ${legacyUsers.deletedCount} legacy users.`);
    }

    const existing = await Tenant.findOne({ slug: TENANT_SLUG }).lean().exec();
    if (existing && args.reset !== true) {
      console.log(
        `ℹ️  Tenant "${TENANT_SLUG}" already exists (id ${String(existing._id)}). Use --reset to recreate.`,
      );
      return;
    }
    if (existing) {
      const tenantId = existing._id;
      await Promise.all(PORTFOLIO_MODELS.map((m) => (m as typeof Project).deleteMany({ tenantId }).exec()));
      await TenantKey.deleteMany({ tenantId }).exec();
      await User.deleteMany({ $or: [{ tenantId }, { email: SUPER_ADMIN_EMAIL }] }).exec();
      await Tenant.deleteOne({ _id: tenantId }).exec();
      console.log(`🧹  Removed the previous "${TENANT_SLUG}" tenant and its data.`);
    }
    // Emails are globally unique: free them if an older record still holds them.
    await User.deleteMany({ email: { $in: [CLIENT_EMAIL, SUPER_ADMIN_EMAIL] } }).exec();

    const tenant = await Tenant.create({
      name: "Vijay Singh Saud",
      slug: TENANT_SLUG,
      status: TENANT_STATUS.ACTIVE,
      publicAccessEnabled: true,
      onboardingStatus: "completed",
      activatedAt: new Date(),
    });
    const tenantId: Types.ObjectId = tenant._id;

    const clientPassword = generatePassword();
    const superAdminPassword = generatePassword();
    const client = await User.create({
      fullName: "Vijay Singh Saud",
      email: CLIENT_EMAIL,
      password: clientPassword,
      role: ROLES.CLIENT_ADMIN,
      tenantId,
      ...(CONTACT_PHONE && { phone: CONTACT_PHONE }),
      jobTitle: "Backend Developer",
      timezone: "Asia/Kolkata",
    });
    tenant.primaryAdminUserId = client._id;
    await tenant.save();
    await User.create({
      fullName: "Vijay Singh Saud",
      email: SUPER_ADMIN_EMAIL,
      password: superAdminPassword,
      role: ROLES.SUPER_ADMIN,
      timezone: "Asia/Kolkata",
    });

    // ── Profile ────────────────────────────────────────────────────────────
    await PortfolioProfile.create({
      tenantId,
      fullName: "Vijay Singh Saud",
      headline: "Backend Developer | Node.js, TypeScript, PostgreSQL, MongoDB",
      titles: [
        "Backend Developer",
        "Node.js & TypeScript Engineer",
        "Multi-tenant SaaS Builder",
        "API Designer",
      ],
      aboutMe: paragraphs(
        "I'm a backend developer based in Noida, India, with 1.5+ years of experience, including more than a year full-time at Appnox Technologies. I build the server side of multi-tenant B2B SaaS products in Node.js and TypeScript, on PostgreSQL and MongoDB.",
        "At Appnox I own backend features for five products end to end: API design, data modelling, background jobs, third-party integrations and production fixes. I wrote most of the backend for Wellness Studio, a clinic management SaaS with around 438 REST endpoints, and MWS Academy, a training and compliance platform that streams 1 GB+ training videos.",
        "The work I enjoy most is the part users never see: access control that fails closed, payment webhooks that are safe to retry, queues that respect provider rate limits, and logs that trace a single request across services. I'm open to backend roles where reliability and clean API design matter.",
      ),
      contactEmail: CLIENT_EMAIL,
      ...(CONTACT_PHONE && { phone: CONTACT_PHONE }),
      showContactDetails: true,
      avatar: cloudinary("PORTFOLIO AVATAR", "6a12efbc86fc55e9c1318eee215f7d2d", "v1747591335"),
      // Previous upload; replace it with the current resume from the dashboard (Profile → Resume).
      resume: cloudinary("PORTFOLIO RESUME", "eb894bed7bc89f6326c07ac147d870f4", "v1747591337", "pdf"),
      portfolioURL: "https://vijay021.netlify.app",
      githubURL: "https://github.com/vss021",
      linkedInURL: "https://www.linkedin.com/in/vijay-singh-saud",
      seo: {
        title: "Vijay Singh Saud · Backend Developer",
        description:
          "Backend developer building multi-tenant SaaS in Node.js, TypeScript, PostgreSQL and MongoDB. Projects, experience and contact.",
      },
    });

    const published = { tenantId, status: "published" as const, publishedAt: new Date() };

    // ── Experience & education (newest first) ──────────────────────────────
    // Each line of a description is shown as one bullet.
    await Timeline.create(
      [
        {
          kind: "experience",
          title: "Software Developer (Backend)",
          organization: "Appnox Technologies, Noida",
          timeline: { from: "Aug 2025", to: "Present" },
          description: lines(
            "Own backend features for 5 products end to end: API design, data modelling, queues, integrations and production fixes. Wrote most of the backend for Wellness Studio and MWS Academy, working with a frontend team and an AI engineer.",
            "Wellness Studio (multi-tenant clinic SaaS): built ~438 REST endpoints over 128 Prisma models with Zod validation, and RBAC on ~235 routes with a startup check that blocks boot if an admin route is unguarded.",
            "Wellness Studio: integrated PayPal multiparty payments with signed webhooks, idempotency keys, a dead-letter queue and reconciliation jobs; hardened auth with 15-minute access tokens and rotating refresh tokens with reuse detection.",
            "Built a shared audit pipeline for two products with batched event ingestion, ~290 classified actions and request-ID tracing.",
            "MWS Academy (training and compliance platform): redesigned access control across 19 modules with organisation-scoped data isolation and fail-closed permission caching.",
            "MWS Academy: built an encrypted email outbox with 4 BullMQ priority lanes and a Redis Lua rate limiter, and a video pipeline for 1 GB+ files (multipart S3 upload, FFmpeg HLS transcoding in workers, CloudFront delivery).",
            "MWS Academy: built an AI admin assistant on the Claude API with intent classification and strict JSON output; admins approve every change.",
            "TravelMatic (Laravel microservices): integrated 4 hotel suppliers (Sabre, RateHawk, CDS, Ospita) over REST and SOAP into one schema, with queued bookings so one failing supplier never fails a search; built the car rental service on the Sabre SDK.",
            "Pipeclose (lead-to-revenue CRM): built two-way Google Calendar sync with OAuth 2.0, push notifications and a transactional outbox (~10 s), and enforced tenant isolation with a Prisma extension that rejects unscoped queries.",
            "My Consultation Studio (in development): designed a modular monolith with an adapter-based Zenoti integration, wrote the HLD/LLD, and set up GitHub Actions CI, Vitest and Docker Compose.",
          ),
        },
        {
          kind: "experience",
          title: "Web Developer Intern",
          organization: "HexSoftwares (Remote)",
          timeline: { from: "Jan 2024", to: "Apr 2024" },
          description: lines(
            "Built responsive web interfaces with HTML, CSS, JavaScript and React.js.",
            "Developed REST endpoints and MongoDB data logic with Node.js and Express.js, and integrated third-party APIs.",
          ),
        },
        {
          kind: "education",
          title: "B.Tech, Computer Science and Engineering",
          organization: "Uttarakhand Technical University, Dehradun",
          timeline: { from: "2020", to: "2024" },
          description:
            "Coursework and projects in data structures and algorithms, database management, operating systems, computer networks and software engineering.",
        },
        {
          kind: "education",
          title: "Senior Secondary (12th), Science",
          timeline: { from: "2018", to: "2020" },
          description:
            "Physics, Chemistry and Mathematics; the point where my interest turned to computer science and engineering.",
        },
        {
          kind: "education",
          title: "Secondary School (10th)",
          timeline: { from: "2008", to: "2018" },
          description: "Focus on science and mathematics.",
        },
      ].map((entry, i) => ({ ...published, ...entry, sortOrder: i })),
    );

    // ── Projects (personal, with public code) ──────────────────────────────
    const PROJECTS = [
      {
        title: "Multi-tenant Portfolio Platform",
        stack: "Full Stack",
        deployed: "No" as const,
        technologies:
          "Node.js, TypeScript, Express, MongoDB, Mongoose, Zod, React, Redux Toolkit, RTK Query, Tailwind CSS, Cloudinary",
        gitRepoLink: "https://github.com/vss021/portfolio-backend",
        projectBanner: projectImage("64c6be99f0d503590160013d56c33c91", "v1742481762"),
        description: paragraphs(
          "A multi-tenant SaaS that gives each client a public portfolio site and a private dashboard to manage it. This portfolio runs on it.",
          "The backend is a modular Express and TypeScript API on MongoDB. Tenant-owned queries go through a tenant-scoping plugin, public pages authenticate with hashed publishable keys instead of cookies, and permissions rather than role names guard every route for the Super Admin and Client Admin roles. Inputs are validated with Zod, and sign-in has account lockout, password reset and an audit trail.",
          "The React frontend serves three audiences from one app: portfolio visitors, prospects requesting a demo, and admins in a dashboard whose menus follow their permissions. The code is on GitHub as portfolio-backend and portfolio-web.",
        ),
      },
      {
        title: "EBookStore",
        stack: "MERN",
        deployed: "Yes" as const,
        technologies: "React.js, Tailwind CSS, Node.js, Express.js, MongoDB, Mongoose, JWT",
        projectLink: "https://store-eight-tan.vercel.app/",
        gitRepoLink: "https://github.com/vss021/ebbok-store",
        projectBanner: projectImage("8414f830475959a69cbacb6721330efa", "v1742480828"),
        description: paragraphs(
          "A MERN web app for browsing and buying eBooks, with role-based authentication for readers and store admins.",
          lines(
            "Readers: browse books, read descriptions, save favourites, manage a cart, place and cancel orders.",
            "Admins: add, update and delete books, change order status, and see each order with its customer details.",
            "JWT authentication for both roles, books sorted by most recently added, and lean CRUD endpoints.",
          ),
        ),
      },
      {
        title: "VSSEstate",
        stack: "MERN",
        deployed: "Yes" as const,
        technologies: "React.js, Node.js, Express.js, MongoDB, Mongoose, Firebase Authentication, JWT, Axios",
        projectLink: "https://vssestate.onrender.com/",
        gitRepoLink: "https://github.com/vss021/VSSEstate",
        projectBanner: projectImage("8f6f66c38196bf5733851b17478fe2dc", "v1742479719"),
        description: paragraphs(
          "A real estate marketplace where owners list properties for rent or sale and buyers search and contact them.",
          lines(
            "Search with filters for location, price, property type and more.",
            "Sign-in with Firebase Authentication (email/password and Google) plus JWT sessions and hashed passwords.",
            "Owners upload property images and manage their listings; buyers message owners directly about a listing.",
          ),
        ),
      },
      {
        title: "Movies021",
        stack: "React.js",
        deployed: "Yes" as const,
        technologies: "React.js, React Router, Axios, TMDB API, Lazy loading, Infinite scroll",
        projectLink: "https://movies021.netlify.app/",
        gitRepoLink: "https://github.com/vss021/Movie",
        projectBanner: projectImage("ec3bacc5ea2a577377446e48101d38af", "v1742479633"),
        description: paragraphs(
          "A movie discovery app built on The Movie Database (TMDB) API.",
          lines(
            "Browse trending, top-rated and newly released movies with infinite scroll and lazy-loaded images.",
            "Search by title, genre or actor, and sort or filter by popularity, release date, rating and genre.",
            "Watch trailers inside the app; responsive layout for phones, tablets and desktops.",
          ),
        ),
      },
      {
        title: "PowerPulse",
        stack: "React.js",
        deployed: "Yes" as const,
        technologies: "React.js, React Router, Axios, REST API integration",
        projectLink: "https://powerpulse01.netlify.app/",
        gitRepoLink: "https://github.com/vss021/PowerPulse-Gym",
        projectBanner: projectImage("7639604066c39c90bad60dbe563326ec", "v1742479563"),
        description: paragraphs(
          "A fitness guide for finding exercises and learning correct form.",
          lines(
            "Search exercises and routines by goal or target muscle group.",
            "Animated demonstrations of each exercise and of how to use gym equipment safely.",
            "Tips for strengthening major muscle groups such as core, legs and upper body.",
          ),
        ),
      },
      {
        title: "Sorting Visualizer",
        stack: "Frontend",
        deployed: "Yes" as const,
        technologies: "JavaScript, HTML, CSS, Bootstrap",
        projectLink: "https://vss021.github.io/Sorting-Visualizer/",
        gitRepoLink: "https://github.com/vss021/Sorting-Visualizer",
        projectBanner: projectImage("f39f1a718d87a5dece03bb278c92724c", "v1742479451"),
        description: paragraphs(
          "An interactive visualiser that animates how sorting algorithms rearrange an array step by step.",
          "Covers Bubble, Selection, Insertion, Merge, Quick and Heap sort, which makes the differences in their behaviour easy to see.",
        ),
      },
      {
        title: "To-Do App",
        stack: "React.js",
        deployed: "Yes" as const,
        technologies: "React.js, Redux Toolkit, Vite",
        projectLink: "https://todo021.netlify.app/",
        gitRepoLink: "https://github.com/vss021/todo2.0",
        projectBanner: projectImage("41da525df0ce043deeabfe880ee77905", "v1742478718"),
        description: paragraphs(
          "A task manager built to practise global state management with Redux Toolkit.",
          lines(
            "Add, edit, delete and complete tasks.",
            "State kept in Redux Toolkit slices and saved to local storage.",
          ),
        ),
      },
      {
        title: "Routing Tech",
        stack: "React.js",
        deployed: "Yes" as const,
        technologies: "React.js, React Router, Tailwind CSS",
        projectLink: "https://routingtech.netlify.app",
        gitRepoLink: "https://github.com/vss021/Router",
        projectBanner: projectImage("d9a1a3e912af87ec94c83bec0e3fade6", "v1742478429"),
        description: paragraphs(
          "A multi-page single-page application built to learn React Router.",
          lines(
            "Nested routes and URL parameters that load data for the current page.",
            "A custom 404 page for unknown routes and a responsive Tailwind layout.",
          ),
        ),
      },
      {
        title: "EBook021",
        stack: "Frontend",
        deployed: "Yes" as const,
        technologies: "HTML, CSS, JavaScript",
        projectLink: "https://vss021.github.io/BookStore-Template/",
        gitRepoLink: "https://github.com/vss021/BookStore-Template",
        projectBanner: projectImage("589cced3448039889df5dd04d9ea7be0", "v1742479124"),
        description: paragraphs(
          "A responsive bookstore landing page template with a book grid, categories and purchase sections.",
          "Built with plain HTML, CSS and JavaScript, with hover effects, smooth scrolling and CSS animations.",
        ),
      },
      {
        title: "TravelPoint",
        stack: "Frontend",
        deployed: "Yes" as const,
        technologies: "HTML, CSS, JavaScript",
        projectLink: "https://traveldesign0.netlify.app/",
        gitRepoLink: "https://github.com/vss021/travel-site",
        projectBanner: projectImage("f858f280bfbd0ef58512b2a8ce0edb74", "v1742478029"),
        description: paragraphs(
          "A responsive travel agency website showcasing destinations, pricing and booking information.",
          "Built with plain HTML, CSS and JavaScript, with smooth scrolling, hover effects and animations.",
        ),
      },
      {
        title: "Stop Watch",
        stack: "Frontend",
        deployed: "Yes" as const,
        technologies: "HTML, CSS, JavaScript",
        projectLink: "https://vss021.github.io/Stop-watch/",
        gitRepoLink: "https://github.com/vss021/Stop-watch",
        projectBanner: projectImage("184f208f8925abc355650e0fea2fca8f", "v1742477556"),
        description: paragraphs(
          "A stopwatch with start, stop, reset and lap times.",
          "Built with plain JavaScript (DOM events and timers) and a responsive layout.",
        ),
      },
    ];
    await Project.create(
      PROJECTS.map((p, i) => ({ ...published, ...p, slug: slugify(p.title), sortOrder: i })),
    );

    // ── Skills ─────────────────────────────────────────────────────────────
    const SKILLS = [
      ["Node.js", "nodejs/nodejs-original", 88],
      ["TypeScript", "typescript/typescript-original", 85],
      ["Express.js", "express/express-original", 88],
      ["PostgreSQL", "postgresql/postgresql-original", 80],
      ["MongoDB", "mongodb/mongodb-original", 82],
      ["Prisma", "prisma/prisma-original", 82],
      ["Redis", "redis/redis-original", 75],
      ["JavaScript", "javascript/javascript-original", 85],
      ["AWS", "amazonwebservices/amazonwebservices-original", 70],
      ["Socket.IO", "socketio/socketio-original", 70],
      ["MySQL", "mysql/mysql-original", 70],
      ["Laravel", "laravel/laravel-original", 65],
      ["PHP", "php/php-original", 65],
      ["React", "react/react-original", 65],
      ["C++", "cplusplus/cplusplus-original", 70],
      ["Java", "java/java-original", 60],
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
      ["Docker", "docker/docker-original"],
      ["GitHub Actions", "githubactions/githubactions-original"],
      ["Git", "git/git-original"],
      ["GitHub", "github/github-original"],
      ["Linux", "linux/linux-original"],
      ["Nginx", "nginx/nginx-original"],
      ["Postman", "postman/postman-original"],
      ["Vitest", "vitest/vitest-original"],
      ["ESLint", "eslint/eslint-original"],
      ["VS Code", "vscode/vscode-original"],
    ] as const;
    await SoftwareApplication.create(
      TOOLS.map(([name, icon], i) => ({ ...published, name, sortOrder: i, svg: devicon(name, icon) })),
    );

    // ── Coding platforms ───────────────────────────────────────────────────
    const PLATFORMS = [
      {
        name: "GeeksforGeeks",
        slug: "geeksforgeeks",
        profileUrl: "https://www.geeksforgeeks.org/user/saud_vijay_021/",
        highlight: "700+ problems solved",
        description:
          "Data structures and algorithms practice across arrays, trees, graphs and dynamic programming.",
      },
      {
        name: "LeetCode",
        slug: "leetcode",
        profileUrl: "https://leetcode.com/u/vijay_singh021/",
        highlight: "600+ problems solved",
        description: "Algorithm problems and contests for interview preparation.",
      },
      {
        name: "CodeChef",
        slug: "codechef",
        profileUrl: "https://www.codechef.com/users/saudvijay",
        highlight: "300+ problems solved",
        description: "Competitive programming and monthly contests.",
      },
    ];
    await CodingPlatform.create(
      PLATFORMS.map(({ slug, ...p }, i) => ({ ...published, ...p, sortOrder: i, icon: brand(slug) })),
    );

    const { token } = await tenantKeyService.issue(String(tenantId));

    console.log("\n✅  Production portfolio created\n");
    console.log(`   Tenant           ${TENANT_SLUG} (${String(tenantId)})`);
    console.log(`   Client Admin     ${CLIENT_EMAIL} / ${clientPassword}`);
    console.log(`   Super Admin      ${SUPER_ADMIN_EMAIL} / ${superAdminPassword}`);
    console.log(`   Publishable key  ${token}`);
    console.log(
      "\n   Passwords are shown only now. Set VITE_PUBLIC_PORTFOLIO_KEY in frontend/.env to the key.\n",
    );
  },
  { guard: assertProductionSeedConfirmed },
);
