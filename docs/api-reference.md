# API reference

Base URL: `/api/v1` · JSON in/out (multipart for file uploads) · every response carries `X-Request-Id`.

## Conventions

| Topic              | Rule                                                                                                                                                                                                                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Success**        | `{ "success": true, "message"?, "data"?, "meta"? }`                                                                                                                                                                                                                                                                                |
| **Error**          | `{ "success": false, "code", "message", "errors"?: [{ field, message }], "requestId" }`. Branch on `code`.                                                                                                                                                                                                                         |
| **Lists**          | `?page=1&limit=20&sort=-createdAt&q=text`. `limit` ≤ 100, `sort` from a per-resource allowlist (prefix `-` = descending), `q` = case-insensitive contains on the resource's search fields. `meta` = `{ page, limit, total, totalPages, hasNextPage, hasPrevPage }`.                                                                |
| **Session auth**   | httpOnly `token` cookie set by `/auth/login` (send with `credentials: "include"`), or `Authorization: Bearer <jwt>`.                                                                                                                                                                                                               |
| **Public auth**    | `X-Portfolio-Key: pk_…` header. Never put it in the URL.                                                                                                                                                                                                                                                                           |
| **CSRF**           | Cookie-authenticated `POST/PUT/PATCH/DELETE` must come from an allowlisted `Origin` (browsers send it automatically).                                                                                                                                                                                                              |
| **Content status** | `status: "draft" \| "published"`. New content defaults to **draft** (legacy routes default to published).                                                                                                                                                                                                                          |
| **Files**          | `multipart/form-data`, one file per field, MIME, size **and content** (magic bytes; SVGs without scripts) checked per field (see each endpoint). Multipart is accepted only on `/client/*` and legacy content/profile writes, and only from an allowed origin with a valid session; elsewhere `415`. Max 10 MB per file, 12 files. |

### Error codes

| Code                     | HTTP | Meaning                                                                 |
| ------------------------ | ---- | ----------------------------------------------------------------------- |
| `VALIDATION_FAILED`      | 400  | Body/query/params/file failed validation. `errors[]` lists every field. |
| `BAD_REQUEST`            | 400  | Malformed request (e.g. invalid JSON)                                   |
| `UNAUTHENTICATED`        | 401  | No/invalid/expired session, or bad credentials                          |
| `INVALID_PORTFOLIO_KEY`  | 401  | Missing, malformed, revoked or expired publishable key                  |
| `FORBIDDEN`              | 403  | Authenticated but lacking the permission, or no tenant workspace        |
| `ORIGIN_NOT_ALLOWED`     | 403  | CORS/CSRF origin check failed, or origin not allowed for the key        |
| `TENANT_READ_ONLY`       | 403  | Tenant status (suspended/offboarding) disables changes                  |
| `NOT_FOUND`              | 404  | Route or record not found, **including another tenant's record**        |
| `CONFLICT`               | 409  | Uniqueness violation (e.g. duplicate slug or email)                     |
| `METHOD_NOT_ALLOWED`     | 405  | Method no longer accepted on this path (see the `Allow` header)         |
| `PAYLOAD_TOO_LARGE`      | 413  | File or body too large                                                  |
| `UNSUPPORTED_MEDIA_TYPE` | 415  | Multipart upload sent to an endpoint that does not accept files         |
| `ACCOUNT_LOCKED`         | 423  | Too many failed logins (15 min)                                         |
| `RATE_LIMITED`           | 429  | Rate limit hit (see `RateLimit` headers)                                |
| `INTERNAL`               | 500  | Bug. Quote `requestId`.                                                 |

## Health

| Method | Path            | Notes                                                    |
| ------ | --------------- | -------------------------------------------------------- |
| GET    | `/health`       | Liveness. `environment`/`uptime` only outside production |
| GET    | `/health/ready` | 200 when MongoDB is connected, else 503                  |

## Public (`X-Portfolio-Key` required)

Read-only, **published** content of the key's tenant, with allowlisted fields. Any origin; no cookies.

| Method | Path                                               | Notes                                                                                                                                                |
| ------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/public/portfolio/profile`                        | `contactEmail`/`phone` only if the owner enabled `showContactDetails`; `contactFormEnabled: boolean` tells the site whether to show its contact form |
| GET    | `/public/portfolio/projects`                       | sort: `sortOrder` (default), `createdAt`, `title`, `updatedAt` · search: title, technologies, stack                                                  |
| GET    | `/public/portfolio/projects/:idOrSlug`             | By ObjectId or slug                                                                                                                                  |
| GET    | `/public/portfolio/skills` · `/:id`                | sort: `sortOrder`, `createdAt`, `title`, `proficiency`                                                                                               |
| GET    | `/public/portfolio/timelines` · `/:id`             | sort: `sortOrder`, `createdAt`, `title`                                                                                                              |
| GET    | `/public/portfolio/software-applications` · `/:id` | sort: `sortOrder`, `createdAt`, `name`                                                                                                               |
| GET    | `/public/portfolio/coding-platforms` · `/:id`      | sort: `sortOrder`, `createdAt`, `name`                                                                                                               |
| POST   | `/public/contact-messages`                         | `{ senderName, senderEmail?, subject, message }` · 5/hour per tenant+IP · `403` when the tenant turned the contact form off                          |

Sorting by `sortOrder` (the default) breaks ties newest first (`createdAt` descending), so items the owner never reordered list newest first.

```bash
curl -H "X-Portfolio-Key: $KEY" "http://localhost:4000/api/v1/public/portfolio/projects?limit=6"
```

## Auth

| Method | Path                          | Access               | Body / notes                                                                                                         |
| ------ | ----------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/login`                 | public, rate-limited | `{ email, password }` → user view + cookie                                                                           |
| POST   | `/auth/logout`                | any                  | revokes the current session server-side (if the cookie is genuine), clears the cookie                                |
| POST   | `/auth/logout-all`            | session              | revokes **every** session of the user (all devices, including this one), clears the cookie → `{ data: { revoked } }` |
| GET    | `/auth/me`                    | session              | `{ user, permissions[], tenant }`. Use `permissions` to drive UI.                                                    |
| PUT    | `/auth/password`              | session              | `{ currentPassword, newPassword, confirmNewPassword }` → new cookie; all other sessions revoked                      |
| POST   | `/auth/password/forgot`       | public, rate-limited | `{ email }` → always the same response, sent before the email is delivered                                           |
| POST   | `/auth/password/reset/:token` | public, rate-limited | `{ password, confirmPassword }` → cookie; all earlier sessions revoked                                               |

Password policy: 8–128 characters with a lowercase letter, an uppercase letter and a digit.

**Sessions.** Every session token carries a `jti` backed by a server-side session record, so logout and "sign out everywhere" take effect immediately. Tokens issued before sessions existed (no `jti`) get `401 UNAUTHENTICATED` once; the user signs in again. See [request-lifecycle.md §8](request-lifecycle.md#8-sessions).

`/auth/me` and the login response include the user's profile fields (`phone`, `jobTitle`, `bio`, `timezone`, `createdAt`) and `preferences`, so the dashboard applies the panel settings on load.

## Account (session, both roles)

Self-service for the signed-in user. Every route acts on the session's own user; there is no way to address another account. Requires `profile:manage:self`.

| Method | Path                   | Body / notes                                                                                                                                                        |
| ------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/account`             | user view incl. `preferences` (defaults filled in)                                                                                                                  |
| PATCH  | `/account/profile`     | `{ fullName, phone?, jobTitle?, bio?, timezone?, email?, currentPassword? }`. `""` clears a field. Changing `email` requires `currentPassword`; a taken email → 409 |
| PATCH  | `/account/preferences` | any subset of the preferences below; other keys keep their value → full preferences                                                                                 |
| DELETE | `/account/preferences` | resets to defaults → full preferences                                                                                                                               |

Preferences (default first): `theme` dark · light · system; `accent` violet · blue · emerald · rose · amber · slate; `density` comfortable · compact; `radius` medium · none · small · large; `fontSize` default · small · large; `sidebar` expanded · collapsed; `hourCycle` auto · h12 · h24; `landingPage` a `/dashboard/…` path (default `/dashboard`); `reduceMotion` boolean. Updates are audited as `account.profile_updated`, `account.preferences_updated` and `account.preferences_reset` (changed field names only, never values).

## Client workspace (session + tenant-scoped)

Tenant = the signed-in Client Admin's tenant. Super Admins get `403`.

| Method | Path                                | Permission                      | Notes                                                                                                                                                                                                                                                                                                                                         |
| ------ | ----------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/client/tenant`                    | `tenant:dashboard:read`         | Name, slug, status, settings                                                                                                                                                                                                                                                                                                                  |
| PATCH  | `/client/tenant/settings`           | `portfolio:write` · write       | `{ contactFormEnabled: boolean }` (strict) → same shape as `GET /client/tenant`. Audited `tenant.settings_updated`                                                                                                                                                                                                                            |
| GET    | `/client/tenant-key`                | `tenant:key:read`               | Key **metadata** only, newest first, at most the 20 most recent keys                                                                                                                                                                                                                                                                          |
| POST   | `/client/tenant-key/rotate`         | `tenant:key:manage:own` · write | `{ reason? }` → `{ keyId, token }` shown once; the previous key stays valid 24 h. The new key **inherits the allowed origins** of the key it replaces                                                                                                                                                                                         |
| PATCH  | `/client/tenant-key/:keyId/origins` | `tenant:key:manage:own` · write | `{ allowedOrigins: string[] }` (≤ 10, normalised to `scheme://host[:port]`; empty = any site)                                                                                                                                                                                                                                                 |
| POST   | `/client/tenant-key/:keyId/revoke`  | `tenant:key:manage:own` · write | Ends a **rotated** key's grace window now; the active key cannot be revoked here (409)                                                                                                                                                                                                                                                        |
| GET    | `/client/audit-events`              | `audit:read:tenant`             | The workspace's activity log, see [Audit log](#audit-log)                                                                                                                                                                                                                                                                                     |
| GET    | `/client/portfolio/profile`         | `portfolio:read`                |                                                                                                                                                                                                                                                                                                                                               |
| PATCH  | `/client/portfolio/profile`         | `portfolio:write`               | Any subset of: `fullName, headline, aboutMe, services (up to 6 of {title, description?}; a JSON string in multipart), contactEmail, phone, showContactDetails, portfolioURL, githubURL, instagramURL, twitterURL, linkedInURL, facebookURL, seoTitle, seoDescription` · files: `avatar` (image ≤3 MB), `resume` (pdf/doc/docx/png/jpeg ≤5 MB) |
| GET    | `/client/{resource}`                | `portfolio:read`                | Includes drafts                                                                                                                                                                                                                                                                                                                               |
| GET    | `/client/{resource}/:id`            | `portfolio:read`                |                                                                                                                                                                                                                                                                                                                                               |
| POST   | `/client/{resource}`                | `portfolio:write`               | See fields below                                                                                                                                                                                                                                                                                                                              |
| PATCH  | `/client/{resource}/:id`            | `portfolio:write`               | Any subset of the create fields                                                                                                                                                                                                                                                                                                               |
| DELETE | `/client/{resource}/:id`            | `portfolio:write`               | Also deletes the media asset                                                                                                                                                                                                                                                                                                                  |
| PUT    | `/client/{resource}/order`          | `portfolio:write` · write       | `{ ids: string[] }` (1–500 unique ObjectIds) → `{ updated: number }`. Sets `sortOrder` = position. All-or-nothing: any unknown id or another tenant's id → `404` and nothing changes. Audited `content.reordered` `{ resource, count }`                                                                                                       |
| GET    | `/client/messages`                  | `messages:read`                 | `?isRead=true\|false&q` · sort `-createdAt` default                                                                                                                                                                                                                                                                                           |
| PATCH  | `/client/messages/:id/read`         | `messages:read` · write         | `{ isRead?: boolean }` (default true). A state change: refused (`TENANT_READ_ONLY`) for suspended/offboarding workspaces. Audited `message.marked_read` / `message.marked_unread`                                                                                                                                                             |
| DELETE | `/client/messages/:id`              | `messages:delete`               |                                                                                                                                                                                                                                                                                                                                               |

`{resource}` and create fields (all also accept `status`, `sortOrder`):

| Resource                | Fields                                                                                             | File                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `projects`              | `title, slug?, description, gitRepoLink, projectLink?, technologies, stack, deployed: "Yes"\|"No"` | `projectBanner` image ≤5 MB (required on create)   |
| `skills`                | `title, proficiency (0–100)`                                                                       | `svg` svg/png/jpeg/webp ≤1 MB (required on create) |
| `timelines`             | `kind?, title, organization?, organizationUrl?, description, from, to?`                            | –                                                  |
| `software-applications` | `name`                                                                                             | `svg` ≤1 MB (required on create)                   |
| `coding-platforms`      | `name, profileUrl, highlight?, description?`                                                       | `icon` (required on create)                        |

"write" in the permission column means the tenant **write** guard also applies: suspended and offboarding workspaces get `TENANT_READ_ONLY` (403).

Content changes are audited: `content.created` and `content.updated` (metadata `{ resource }` only, never the payload), plus `content.published` / `content.unpublished` when the status changes and `content.deleted`. A PATCH that only toggles `status` records just the publish event.

Timeline `kind` is `experience` (default; also for older entries) or `education`. `organization` is the company or institution, and `organizationUrl` (http(s), `""` clears it) its website.

Project slugs are generated from the title (unique per tenant) unless given; renaming does not change the slug.

**Project gallery** (besides the banner, up to 12 images per project):

| Method | Path                                   | Notes                                                                                                                                                                                                    |
| ------ | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/client/projects/:id/images`          | multipart, field `images` repeated for each file (1–12 per request), each PNG/JPEG/WEBP/GIF/AVIF ≤ 5 MB → full project with `gallery: [{ _id, url }]`. All-or-nothing: if any upload fails, none is kept |
| DELETE | `/client/projects/:id/images/:imageId` | removes one image and its stored file → full project                                                                                                                                                     |

**Project banner images.** `projectBanner` is the cover. It is the first slide and the image used on cards and lists. A project can have up to **5 more** banner images, shown after the cover. Public project responses include `banners: [{ url }]`.

| Method | Path                                          | Behaviour                                                                                                                                                                                                                                                |
| ------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/client/projects/:id/banners`                | Multipart. Repeat the field `banners` once per file, 1–5 files per request. Each file must be PNG, JPEG, WEBP, GIF or AVIF, at most 5 MB. Returns the full project, including `banners: [{ _id, url }]`. All-or-nothing; adding beyond 5 in total → 400. |
| DELETE | `/client/projects/:id/banners/:imageId`       | Removes one banner and its stored file. Returns the full project.                                                                                                                                                                                        |
| POST   | `/client/projects/:id/banners/:imageId/cover` | Makes that banner the cover. It swaps places with the current cover; no file is uploaded or deleted. Returns the full project. Audited as `project.cover_changed`.                                                                                       |

All three are tenant writes: read-only workspaces get 403, and another tenant's project or image gets 404. They are audited as `project.banners_added`, `project.banner_removed` and `project.cover_changed`. Deleting a project also deletes every banner file.

The public project includes `gallery[].url`. Deleting a project deletes its gallery files too.

## Booking (public, no key)

| Method | Path                    | Notes                                                                                                                                                                                                                                                                                               |
| ------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/public/demo-requests` | `{ name, email, phone?, portfolioName, profession?, message?, preferredDemoAt?, timezone?, consent: true }`. Any origin, no cookies, 5/hour per IP, honeypot field `website`. Creates a `new_request` lead only (never a tenant or user). Repeat requests within 30 days are flagged, not rejected. |

### Client invitation (public, no key, no session)

| Method | Path                                | Notes                                                                                                                                                                                                                                                                                                            |
| ------ | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/public/invitations/:token`        | `{ name, email, portfolioName, expiresAt }` for the invitation page                                                                                                                                                                                                                                              |
| POST   | `/public/invitations/:token/accept` | Body `{ password }` (**required**, password policy; invalid → `400` on `body.password` and the invitation stays usable). Creates the workspace with that password, completes the lead and emails a confirmation **without credentials** → `{ email, workspaceName, emailed }`. Never returns the password or key |

The token comes from the approval email: 64 hex characters, stored only as a SHA-256 hash, valid 14 days and usable once. Errors: `INVITATION_INVALID` (404, unknown, already accepted, or the lead is no longer approved) and `INVITATION_EXPIRED` (410). Responses are `no-store`, rate-limited to 30 per 15 minutes per IP.

## Platform admin (Super Admin session)

Every route checks a platform permission. Client Admins get `403`.

| Method | Path                             | Permission                | Notes                                                                                                                                                                                   |
| ------ | -------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/admin/dashboard`               | `platform:dashboard:read` | Lead counts per stage, upcoming demos, recent requests, tenants per status                                                                                                              |
| GET    | `/admin/leads`                   | `leads:read`              | Table view: `?stage&q&page&limit&sort` (sort: `createdAt`, `updatedAt`, `name`, `demo.scheduledAt`)                                                                                     |
| GET    | `/admin/leads/board`             | `leads:read`              | Kanban view: every stage with its `total` and up to 50 newest cards (`?q`)                                                                                                              |
| GET    | `/admin/leads/:id`               | `leads:read`              | Full lead incl. activity timeline (newest first)                                                                                                                                        |
| PATCH  | `/admin/leads/:id/stage`         | `leads:manage`            | `{ stage, reason?, note?, demo? }`. Validated transition, see data-flow §9                                                                                                              |
| PATCH  | `/admin/leads/:id`               | `leads:manage`            | `{ assigneeUserId?, demo? }`                                                                                                                                                            |
| POST   | `/admin/leads/:id/activities`    | `leads:manage`            | `{ type: "note" \| "call" \| "email" \| "meeting", note }`                                                                                                                              |
| POST   | `/admin/leads/:id/notes`         | `leads:manage`            | `{ body }` (≤ 5000 chars) → full lead                                                                                                                                                   |
| PATCH  | `/admin/leads/:id/notes/:noteId` | `leads:manage`            | `{ body?, pinned? }`; editing the body sets `editedAt` → full lead                                                                                                                      |
| DELETE | `/admin/leads/:id/notes/:noteId` | `leads:manage`            | → full lead; 404 if the note does not exist                                                                                                                                             |
| POST   | `/admin/leads/:id/invitation`    | `onboarding:manage`       | Approved leads only: issue a new invitation link (the old one stops working) and email it → full lead. There is no admin provisioning route: only the client accepting completes a lead |
| GET    | `/admin/tenants`                 | `tenants:read:any`        | `?status&q&page&limit&sort`                                                                                                                                                             |
| GET    | `/admin/tenants/:id`             | `tenants:read:any`        | Metadata + key metadata (never content)                                                                                                                                                 |
| PATCH  | `/admin/tenants/:id/status`      | `tenants:manage:any`      | `{ status, reason?, publicAccessEnabled? }`. Policy transitions only; a reason (≥ 3 characters) is required to suspend, offboard **or archive**; archiving revokes keys                 |
| POST   | `/admin/tenants/:id/keys/rotate` | `tenant:key:rotate`       | `{ reason }` → new token, shown once; old keys stay valid for 24 h; the new key inherits the allowed origins. `404` if the tenant does not exist                                        |
| GET    | `/admin/audit-events`            | `audit:read:platform`     | Every audit event, see [Audit log](#audit-log)                                                                                                                                          |

In `GET /admin/leads/:id`, `activities` (an append-only log, newest first) carry `actorName`. `notes` (private and editable) are sorted pinned first, then newest, and carry `authorName`. A lead with the old single `internalNotes` text has it converted into its first note the first time it is read. List and board responses never include activities or notes.

Growth bounds: a lead holds at most **500 notes** (adding another → `409`, delete or edit an older one) and keeps the newest **1000 activities** (older entries are dropped automatically; activities are mostly written by the system, so they are never refused). Logging an activity is audited as `lead.activity_added` `{ type }`.

When a paused lead (`on_hold` / `no_response`) resumes, its pause `closedReason` is cleared. A new reason (e.g. moving to `rejected`) replaces it.

## Audit log

Paginated with the standard envelope (`data[]`, `meta`), newest first (`sort=-createdAt` only), `limit` ≤ 100 (default 25).

| Method | Path                   | Permission                              | Query                                                                              |
| ------ | ---------------------- | --------------------------------------- | ---------------------------------------------------------------------------------- |
| GET    | `/admin/audit-events`  | `audit:read:platform`                   | `page, limit, action, tenantId, actorUserId, outcome (success\|failure), from, to` |
| GET    | `/client/audit-events` | `audit:read:tenant` + tenant read guard | `page, limit, action, from, to` (any other parameter, e.g. `tenantId`, is ignored) |

`action` matches exactly, or as a prefix when it ends with `.` (`content.` → every content event). `from`/`to` are ISO dates (inclusive); `from` after `to` → `400`.

Item:

```ts
{
  id: string; action: string; actorType: "user" | "system" | "api_key";
  actor: { id: string; name: string; email: string } | null; // null for system events or deleted users
  targetType?: string; targetId?: string;
  tenant?: { id: string; name: string; slug: string } | null; // admin endpoint only
  outcome: "success" | "failure"; reason?: string;
  metadata?: Record<string, unknown>;
  requestId?: string; // admin endpoint only
  createdAt: string;
}
```

The client endpoint is always scoped to the session's tenant, never returns sales-pipeline or platform actions (`lead.*`, `user.*`, `platform.*`, `cli.*`) even with an `action` filter, and strips `ip`, `userAgent` and `requestId` from `metadata`. Actors and tenants are resolved in the same query as the page (no N+1).

## Legacy routes (deprecated)

Kept only for the pre-v1 frontend. They respond with `Deprecation: true` and the old keys (`projects`, `user`, …). Same validation, permissions and tenant isolation as v1.

| Legacy                                                                                    | Use instead                                                                       |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /project/getall`, `/skill/getall`, `/timeline/getall`, `/softwareapplication/getall` | `GET /public/portfolio/{resource}` (site) or `GET /client/{resource}` (dashboard) |
| `GET /project/get/:id`                                                                    | `GET /public/portfolio/projects/:idOrSlug` or `GET /client/projects/:id`          |
| `POST /{x}/add` · `PUT /{x}/update/:id` · `DELETE /{x}/delete/:id`                        | `POST` · `PATCH` · `DELETE /client/{resource}[/:id]`                              |
| `POST /message/send`                                                                      | `POST /public/contact-messages`                                                   |
| `GET /message/getall` · `DELETE /message/delete/:id`                                      | `GET /client/messages` · `DELETE /client/messages/:id`                            |
| `POST /user/login` · `POST /user/logout` (`GET` now answers 405)                          | `POST /auth/login` · `POST /auth/logout`                                          |
| `GET /user/me` (identity + profile merged)                                                | `GET /auth/me` + `GET /client/portfolio/profile`                                  |
| `GET /user/portfolio`                                                                     | `GET /public/portfolio/profile`                                                   |
| `PUT /user/me/profile/update` (changing `email` requires `currentPassword`)               | `PATCH /client/portfolio/profile`                                                 |
| `PUT /user/password/update`                                                               | `PUT /auth/password`                                                              |
| `POST /user/password/forgot` · `PUT /user/password/reset/:token`                          | `POST /auth/password/forgot` · `POST /auth/password/reset/:token`                 |

Legacy public reads without a key are served from `LEGACY_PUBLIC_TENANT_ID`. If it's unset, they fail closed with `INVALID_PORTFOLIO_KEY`.
