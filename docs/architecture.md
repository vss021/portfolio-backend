# Architecture

The backend is a **modular monolith**: one deployable Express + TypeScript app on MongoDB, split into feature modules with strict, lint-enforced boundaries. It serves three kinds of callers:

| Caller                                     | How it identifies itself          | What it can do                                                  |
| ------------------------------------------ | --------------------------------- | --------------------------------------------------------------- |
| **Public portfolio frontend** (any domain) | `X-Portfolio-Key` publishable key | Read one tenant's _published_ content; submit a contact message |
| **Client Admin** (dashboard)               | Session cookie                    | Manage their own tenant's portfolio                             |
| **Super Admin** (platform operator)        | Session cookie                    | Platform operations; **no** routine access to tenant content    |

## 1. Layers

```mermaid
flowchart TB
  subgraph entry["Entry points"]
    main["main.ts<br/>process lifecycle"]
    cli["cli/*<br/>ops commands"]
    db["database/*<br/>migrations, seeds"]
  end
  app["app.ts<br/>Express composition"]
  http["http/<br/>v1.router (route families) · legacy/ adapter"]
  subgraph modules["modules/ (features)"]
    auth & users & tenants & portfolio & audit & leads & platform
  end
  subgraph shared["shared/ (foundation, no business rules)"]
    shttp["http"] & rbac & tenancy & database & validation & events & infra
  end
  config["config/<br/>env, database connection"]

  main --> app --> http --> modules --> shared --> config
  cli --> modules
  db --> modules
```

Dependencies point **downwards only**. `shared/` never imports a module; modules never import `http/`; a module uses another module only through its `index.ts`.

## 2. Folder map

```
src/
├── main.ts                 Process lifecycle: connect DB, listen, graceful shutdown, crash handlers
├── app.ts                  Express composition only (middleware order = request lifecycle). No I/O.
├── config/
│   ├── env.ts              Zod-validated environment; the process refuses to boot if invalid
│   └── database.ts         Mongoose connection (autoIndex on in dev, off in prod/scripts)
├── http/
│   ├── v1.router.ts        Mounts route FAMILIES (/public, /auth, /client, legacy) with their CORS/CSRF policy
│   ├── health.routes.ts    Liveness + readiness
│   └── legacy/             Deprecated pre-v1 routes + response adapter (delete the folder to remove)
├── modules/                Features. Each exposes a public API via index.ts
│   ├── account/            Self-service: own profile and dashboard (panel) preferences
│   ├── auth/               Login, sessions (JWT + cookie), password lifecycle, `authenticate`
│   ├── users/              Identity persistence (email, password hash, role, tenant, profile, preferences)
│   ├── tenants/            Tenants, lifecycle policy, publishable keys, tenant-context middleware
│   ├── audit/              Append-only audit log; subscribes to every domain event
│   ├── leads/              Booking requests and the onboarding lifecycle → provisioning
│   ├── platform/           Super Admin console composition (/admin dashboard + module admin routers)
│   └── portfolio/          Tenant content
│       ├── content/        Shared CRUD factory (service, controller, routes) for all content types
│       ├── profile/        One portfolio profile per tenant
│       ├── projects/  skills/  timelines/  software-applications/   Content types (use content/)
│       ├── messages/       Contact-form inbox
│       └── portfolio.routes.ts   Public + client routers for the whole module
├── mail/                   Transactional email (no module imports; callers pass plain data)
│   ├── layout/             theme.ts (tokens), components.ts (button, details, callout, steps; escaping), layout.ts (shell)
│   ├── templates/          One folder per email: index.ts (data + subject), html.ts, text.ts
│   │                       demo-scheduled · lead-approved · workspace-ready · password-reset
│   └── mail.service.ts     render + send; never throws (returns { sent })
├── shared/                 Cross-cutting building blocks (no business rules, no module imports)
│   ├── http/               ApiError + codes, respond(), asyncHandler, actorOf, middleware/
│   ├── rbac/               Permissions, roles → permissions, authorize()
│   ├── tenancy/            TenantContext, fail-closed tenantScopedPlugin
│   ├── database/           BaseRepository, TenantRepository, schema plugins
│   ├── validation/         Reusable Zod primitives, list-query schema
│   ├── events/             In-process domain event bus
│   ├── infra/              Adapters: logger (winston), mailer (nodemailer), media-storage (Cloudinary)
│   └── types/express.d.ts  req.id / req.user / req.tenantContext typing
├── cli/                    Ops commands (super-admin bootstrap, key management, role change, mail preview)
└── database/
    ├── migrations/         Versioned, idempotent data migrations
    └── seeds/              Local development data
tests/
├── setup.ts                Test env + mocks for Cloudinary and SMTP
├── support/factories.ts    In-memory MongoDB, tenant fixtures, login helpers
├── integration/            Auth, CORS, CSRF behaviour
└── isolation/              Cross-tenant matrix (release blocker)
```

## 3. Anatomy of a module

```
modules/<name>/
├── <entity>.model.ts        Mongoose schema, indexes, plugins. Internal to the module.
├── <entity>.schemas.ts      Zod request schemas (the single source of input types)
├── <entity>.service.ts      Business rules. Transport-agnostic: no Express.
├── <entity>.controller.ts   HTTP ⇄ service translation only. Never touches models.
├── <entity>.routes.ts       Route → middleware chain (validation, auth, permissions)
├── *.middleware.ts          Module-specific middleware (e.g. tenant-access)
└── index.ts                 The module's PUBLIC API. Everything else is private.
```

A request flows `route → (validate, authorize, tenant) → controller → service → repository → model`.

| Layer          | Knows about                                               | Must not know about                         |
| -------------- | --------------------------------------------------------- | ------------------------------------------- |
| **routes**     | URLs, middleware order, which schema validates what       | Business rules                              |
| **controller** | `req`/`res`, which service to call, the response envelope | Models, Mongoose, other modules' internals  |
| **service**    | Business rules, other modules (via index), events         | Express, `req`/`res`, file-upload libraries |
| **repository** | Queries, projections, tenant scope                        | HTTP, business rules                        |
| **model**      | Schema, indexes, invariants                               | Everything above                            |

## 4. Dependency rules (enforced by ESLint)

These rules are in `eslint.config.mjs`. Breaking one fails `npm run lint`.

| Rule                                                                                               | Why                                                              |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| No deep imports into another module (`@/modules/x/internal`): use `@/modules/x`                    | Modules can refactor internals freely; their surface is explicit |
| No `../../` climbing out of a module: use `@/shared/…` or `@/modules/<name>`                       | Makes cross-boundary dependencies visible in every import line   |
| `shared/` may not import `modules/` or `http/`                                                     | Keeps the foundation reusable and cycle-free                     |
| `*.controller.ts` may not import models or `mongoose`                                              | Controllers stay thin; all data access goes through services     |
| `*.service.ts` / `*.repository.ts` / `*.model.ts` may not import `express` or `express-fileupload` | Services are testable and reusable from CLI, jobs and events     |

**Exceptions** (also configured): `src/database/**` (migrations, seeds) and `tests/**` may import models directly, because they operate on data rather than through the API.

## 5. Key design decisions

### Tenant isolation is enforced in code, not by convention

- Every tenant-owned model uses `tenantScopedPlugin`. Any Mongoose query or aggregate **without** a `tenantId` filter throws `TenantScopeError` (fail-closed).
- Services use `TenantRepository`, whose every method takes the trusted `TenantContext` and ANDs `tenantId` into the filter. There is no unscoped method.
- `TenantContext` is created only by two middlewares: `resolvePublicTenant` (verified publishable key) and `requireTenantAccess` (verified session). Nothing reads a tenant ID from the request.
- Another tenant's record is answered with **404**, never 403, so existence is not confirmed.
- The `tests/isolation` suite proves this for every resource and every legacy alias. A mutation check (breaking the scope in `TenantRepository`) fails 29 of its tests.

### Route families instead of one global policy

`/public` (any origin, no cookies, tenant from the key), `/auth` and `/client` (strict origin allowlist, cookies, CSRF origin guard), and the legacy aliases. Each family declares its CORS, CSRF and tenant-resolution rules in one place: `http/v1.router.ts`.

### Events decouple side effects

Services publish domain events (`auth.login`, `content.published`, `tenant_key.rotated`, …) on `shared/events`. The audit module subscribes and persists every event. Publishers never import the audit module, and future subscribers (notifications, webhooks) plug in without touching services. Handler failures are logged and never fail the committed operation.

### One content factory for all content types

Projects, skills, timelines and software applications share `portfolio/content/` (service, controller and routes). Tenant scope, draft visibility, public field allowlists, media upload/rollback and publish events behave identically for every type, and are tested once. A type only declares what differs: fields, search fields, public projection, an optional media field, and `prepareCreate`/`prepareUpdate` hooks.

### Legacy is an adapter, not a branch

Deprecated routes live only in `http/legacy/`. They reuse the same controllers, validation and tenant middleware; `legacyShape()` rewrites `{ data }` into the old `{ projects }`/`{ user }` shapes. No controller contains legacy conditionals. To remove legacy, delete the folder and its one mount line.

### Lean reads, validated writes

Reads use `.lean()` with explicit projections (dashboard vs public allowlist). Writes go through Mongoose with `runValidators`. Every list is paginated (max 100), sortable only on allowlisted fields, and backed by a compound index whose first key is `tenantId`.

### Toolchain

TypeScript **6.0** (strict, `noUncheckedIndexedAccess`). TypeScript 7's native compiler has no plugin API yet, so `typescript-eslint` type-aware linting can't run on it. The `@/` path alias is resolved by `tsx` (dev), `tsc-alias` (build) and Vitest (tests).
