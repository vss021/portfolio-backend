# Portfolio Platform API

A multi-tenant backend for the portfolio service, built with Express, TypeScript, MongoDB and Zod. It serves Super Admins (the platform operator), Client Admins (one per tenant), and public portfolio frontends that identify their tenant with a publishable key.

Full requirements review and phased roadmap: [`../doc/multi-tenant-implementation-plan.md`](../doc/multi-tenant-implementation-plan.md)

```bash
npm run dev                 # watch mode
npm test                    # Vitest + Supertest + in-memory MongoDB (incl. cross-tenant matrix)
npm run type-check          # strict TS
npm run build && npm start  # production build

npm run migrate:tenancy -- --dry-run                 # single → multi-tenant (see "Migration")
npm run bootstrap:super-admin -- --email ops@x.com --name "Ops"
npm run tenant:key -- --tenant <slug> --issue|--rotate|--revoke|--list [--reason ".."] [--origins https://a.com]
npm run user:role -- --email a@x.com --role client_admin --tenant <slug>
```

## Route families

Each route family has its own CORS policy, CSRF protection and source of tenant context:

| Prefix (`/api/v1`) | Who | Tenant from | CORS / CSRF | Envelope |
|---|---|---|---|---|
| `/public/portfolio/*`, `/public/contact-messages` | portfolio frontends | `X-Portfolio-Key` header | any origin, **no credentials** | `{ data, meta }` |
| `/auth/*` | everyone with an account | – | strict allowlist + cookies + origin guard | `{ data }` |
| `/client/*` | Client Admin | verified session | strict + origin guard | `{ data, meta }` |
| legacy (`/project/getall`, `/user/me`, …) | current dashboard (deprecated) | session, else key, else `LEGACY_PUBLIC_TENANT_ID` | strict | legacy keys (`projects`, `user`, …) + `Deprecation` header |

A publishable key grants read access to **published** data only, plus contact-form submission. It never authenticates a user, reveals drafts, or permits writes.

### Public (key required)
`GET /public/portfolio/profile` · `/projects` · `/projects/:slug|:id` · `/skills` · `/timelines` · `/software-applications` · `POST /public/contact-messages`

### Auth
`POST /auth/login` · `POST /auth/logout` · `GET /auth/me` (user, permissions, tenant) · `PUT /auth/password` · `POST /auth/password/forgot` · `POST /auth/password/reset/:token`

### Client workspace
`GET /client/tenant` · `GET /client/tenant-key` (metadata only) · `GET|PATCH /client/portfolio/profile` ·
`GET|POST /client/{projects,skills,timelines,software-applications}` · `GET|PATCH|DELETE …/:id` ·
`GET /client/messages` · `PATCH /client/messages/:id/read` · `DELETE /client/messages/:id`

Lists accept `?page&limit(≤100)&sort=-createdAt&q=`. Content accepts `status: draft|published` and `sortOrder`. New content defaults to **draft**. Content created through the legacy routes is published by default, because the old dashboard has no publish button.

## Isolation model

- **Tenant context** (`req.tenantContext`) is created only by `resolvePublicTenant` (verified key) or `requireTenantAccess` (verified session). No route reads a tenant ID from the body, query string or a custom header.
- **`TenantRepository`** requires the context on every call and adds `{ tenantId }` to every filter. A record owned by another tenant returns **404**.
- **Fail-closed guard** (`tenantScopedPlugin`): any Mongoose query or aggregate on a tenant-owned model *without* a `tenantId` filter throws `TenantScopeError`.
- **Tenant status policy** (`constants/lifecycle.ts`): `provisioning` allows dashboard edits but no public access; `suspended` makes the dashboard read-only, with public visibility controlled by `publicAccessEnabled`; `archived` blocks everything.
- **Media** is stored under `tenants/<tenantId>/…`. Deleting an asset under another tenant's prefix is refused.
- **Super Admins have no tenant content access** (they get 403 on `/client/*`).
- **Audit log** (`AuditEvent`, append-only): records logins (success and failure), password events, key issue/rotate/revoke, publish/unpublish, deletions and profile changes.

## Roles

| Permission | super_admin | client_admin |
|---|:-:|:-:|
| platform: leads, onboarding, tenants, platform users, platform audit | ✅ | – |
| portfolio read/write/publish, messages, tenant audit (own tenant) | – | ✅ |
| tenant key: read | ✅ | ✅ (own tenant, metadata only) |
| tenant key: rotate | ✅ | – |

The registry is in `constants/permissions.ts` and `constants/roles.ts`. Routes check permissions, never role names.

## Migration (single → multi-tenant)

1. **Back up the database** (Atlas snapshot or `mongodump`) and verify you can restore it.
2. `npm run migrate:tenancy -- --dry-run`, then review the output.
3. `npm run migrate:tenancy`. This creates tenant #1, assigns every document to it, sets `status` from the legacy `isPublished`, backfills slugs, copies the profile out of `User`, makes the owner `client_admin`, issues the publishable key (**printed once**) and creates indexes. It is idempotent and non-destructive; the legacy fields are kept.
4. Add `LEGACY_PUBLIC_TENANT_ID=<printed id>` to `.env` until the frontend sends `X-Portfolio-Key`.
5. `npm run bootstrap:super-admin -- --email <a different email>`. Emails are global identities, so the platform operator needs a separate account from the tenant owner.

Rollback: redeploy the previous build. It ignores the new fields.

## Layout

```
src/
├── constants/    permissions · roles · lifecycle (tenant + content status policy)
├── core/         BaseRepository (platform) · TenantRepository (tenant-owned) · tenancy (context + guard)
│                 contentService / contentController (shared content CRUD) · validation · schemaPlugins
├── middlewares/  auth · tenant (resolvePublicTenant, requireTenantAccess) · security (CORS families,
│                 CSRF, cache/Vary) · rateLimit (per IP, per key, per tenant) · upload · validate · errors
├── modules/      auth · tenant · tenantKey · audit · portfolioProfile · project · skill · timeline ·
│                 softwareApplication · message · user
├── routes/       public · auth · client · legacy · content (resource registry)
└── scripts/      migrate-001-tenancy · bootstrap-super-admin · tenant-key · setRole
tests/            setup (mocks Cloudinary/SMTP) · helpers · tenant-isolation · auth
```
