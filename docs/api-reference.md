# API reference

Base URL: `/api/v1` · JSON in/out (multipart for file uploads) · every response carries `X-Request-Id`.

## Conventions

| Topic              | Rule                                                                                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Success**        | `{ "success": true, "message"?, "data"?, "meta"? }`                                                                                                                                                                                                                 |
| **Error**          | `{ "success": false, "code", "message", "errors"?: [{ field, message }], "requestId" }`. Branch on `code`.                                                                                                                                                          |
| **Lists**          | `?page=1&limit=20&sort=-createdAt&q=text`. `limit` ≤ 100, `sort` from a per-resource allowlist (prefix `-` = descending), `q` = case-insensitive contains on the resource's search fields. `meta` = `{ page, limit, total, totalPages, hasNextPage, hasPrevPage }`. |
| **Session auth**   | httpOnly `token` cookie set by `/auth/login` (send with `credentials: "include"`), or `Authorization: Bearer <jwt>`.                                                                                                                                                |
| **Public auth**    | `X-Portfolio-Key: pk_…` header. Never put it in the URL.                                                                                                                                                                                                            |
| **CSRF**           | Cookie-authenticated `POST/PUT/PATCH/DELETE` must come from an allowlisted `Origin` (browsers send it automatically).                                                                                                                                               |
| **Content status** | `status: "draft" \| "published"`. New content defaults to **draft** (legacy routes default to published).                                                                                                                                                           |
| **Files**          | `multipart/form-data`, one file per field, MIME and size checked per field (see each endpoint).                                                                                                                                                                     |

### Error codes

| Code                    | HTTP | Meaning                                                                 |
| ----------------------- | ---- | ----------------------------------------------------------------------- |
| `VALIDATION_FAILED`     | 400  | Body/query/params/file failed validation. `errors[]` lists every field. |
| `BAD_REQUEST`           | 400  | Malformed request (e.g. invalid JSON)                                   |
| `UNAUTHENTICATED`       | 401  | No/invalid/expired session, or bad credentials                          |
| `INVALID_PORTFOLIO_KEY` | 401  | Missing, malformed, revoked or expired publishable key                  |
| `FORBIDDEN`             | 403  | Authenticated but lacking the permission, or no tenant workspace        |
| `ORIGIN_NOT_ALLOWED`    | 403  | CORS/CSRF origin check failed, or origin not allowed for the key        |
| `TENANT_READ_ONLY`      | 403  | Tenant status (suspended/offboarding) disables changes                  |
| `NOT_FOUND`             | 404  | Route or record not found, **including another tenant's record**        |
| `CONFLICT`              | 409  | Uniqueness violation (e.g. duplicate slug or email)                     |
| `PAYLOAD_TOO_LARGE`     | 413  | File or body too large                                                  |
| `ACCOUNT_LOCKED`        | 423  | Too many failed logins (15 min)                                         |
| `RATE_LIMITED`          | 429  | Rate limit hit (see `RateLimit` headers)                                |
| `INTERNAL`              | 500  | Bug. Quote `requestId`.                                                 |

## Health

| Method | Path            | Notes                                   |
| ------ | --------------- | --------------------------------------- |
| GET    | `/health`       | Liveness                                |
| GET    | `/health/ready` | 200 when MongoDB is connected, else 503 |

## Public (`X-Portfolio-Key` required)

Read-only, **published** content of the key's tenant, with allowlisted fields. Any origin; no cookies.

| Method | Path                                               | Notes                                                                                               |
| ------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| GET    | `/public/portfolio/profile`                        | `contactEmail`/`phone` only if the owner enabled `showContactDetails`                               |
| GET    | `/public/portfolio/projects`                       | sort: `sortOrder` (default), `createdAt`, `title`, `updatedAt` · search: title, technologies, stack |
| GET    | `/public/portfolio/projects/:idOrSlug`             | By ObjectId or slug                                                                                 |
| GET    | `/public/portfolio/skills` · `/:id`                | sort: `sortOrder`, `createdAt`, `title`, `proficiency`                                              |
| GET    | `/public/portfolio/timelines` · `/:id`             | sort: `sortOrder`, `createdAt`, `title`                                                             |
| GET    | `/public/portfolio/software-applications` · `/:id` | sort: `sortOrder`, `createdAt`, `name`                                                              |
| POST   | `/public/contact-messages`                         | `{ senderName, senderEmail?, subject, message }` · 5/hour per tenant+IP                             |

```bash
curl -H "X-Portfolio-Key: $KEY" "http://localhost:4000/api/v1/public/portfolio/projects?limit=6"
```

## Auth

| Method | Path                          | Access               | Body / notes                                                                                |
| ------ | ----------------------------- | -------------------- | ------------------------------------------------------------------------------------------- |
| POST   | `/auth/login`                 | public, rate-limited | `{ email, password }` → user view + cookie                                                  |
| POST   | `/auth/logout`                | any                  | clears the cookie                                                                           |
| GET    | `/auth/me`                    | session              | `{ user, permissions[], tenant }`. Use `permissions` to drive UI.                           |
| PUT    | `/auth/password`              | session              | `{ currentPassword, newPassword, confirmNewPassword }` → new cookie; older sessions revoked |
| POST   | `/auth/password/forgot`       | public, rate-limited | `{ email }` → always the same response                                                      |
| POST   | `/auth/password/reset/:token` | public, rate-limited | `{ password, confirmPassword }` → cookie                                                    |

Password policy: 8–128 characters with a lowercase letter, an uppercase letter and a digit.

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

| Method | Path                        | Permission              | Notes                                                                                                                                                                                                                                                                |
| ------ | --------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/client/tenant`            | `tenant:dashboard:read` | Name, slug, status, settings                                                                                                                                                                                                                                         |
| GET    | `/client/tenant-key`        | `tenant:key:read`       | Key **metadata** only                                                                                                                                                                                                                                                |
| GET    | `/client/portfolio/profile` | `portfolio:read`        |                                                                                                                                                                                                                                                                      |
| PATCH  | `/client/portfolio/profile` | `portfolio:write`       | Any subset of: `fullName, headline, aboutMe, contactEmail, phone, showContactDetails, portfolioURL, githubURL, instagramURL, twitterURL, linkedInURL, facebookURL, seoTitle, seoDescription` · files: `avatar` (image ≤3 MB), `resume` (pdf/doc/docx/png/jpeg ≤5 MB) |
| GET    | `/client/{resource}`        | `portfolio:read`        | Includes drafts                                                                                                                                                                                                                                                      |
| GET    | `/client/{resource}/:id`    | `portfolio:read`        |                                                                                                                                                                                                                                                                      |
| POST   | `/client/{resource}`        | `portfolio:write`       | See fields below                                                                                                                                                                                                                                                     |
| PATCH  | `/client/{resource}/:id`    | `portfolio:write`       | Any subset of the create fields                                                                                                                                                                                                                                      |
| DELETE | `/client/{resource}/:id`    | `portfolio:write`       | Also deletes the media asset                                                                                                                                                                                                                                         |
| GET    | `/client/messages`          | `messages:read`         | `?isRead=true\|false` · sort `-createdAt` default                                                                                                                                                                                                                    |
| PATCH  | `/client/messages/:id/read` | `messages:read`         | `{ isRead?: boolean }` (default true)                                                                                                                                                                                                                                |
| DELETE | `/client/messages/:id`      | `messages:delete`       |                                                                                                                                                                                                                                                                      |

`{resource}` and create fields (all also accept `status`, `sortOrder`):

| Resource                | Fields                                                                                             | File                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `projects`              | `title, slug?, description, gitRepoLink, projectLink?, technologies, stack, deployed: "Yes"\|"No"` | `projectBanner` image ≤5 MB (required on create)   |
| `skills`                | `title, proficiency (0–100)`                                                                       | `svg` svg/png/jpeg/webp ≤1 MB (required on create) |
| `timelines`             | `kind?, title, organization?, organizationUrl?, description, from, to?`                            | –                                                  |
| `software-applications` | `name`                                                                                             | `svg` ≤1 MB (required on create)                   |

Timeline `kind` is `experience` (default; also for older entries) or `education`. `organization` is the company or institution, and `organizationUrl` (http(s), `""` clears it) its website.

Project slugs are generated from the title (unique per tenant) unless given; renaming does not change the slug.

**Project gallery** (besides the banner, up to 12 images per project):

| Method | Path                                   | Notes                                                                                                                                                                                                    |
| ------ | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/client/projects/:id/images`          | multipart, field `images` repeated for each file (1–12 per request), each PNG/JPEG/WEBP/GIF/AVIF ≤ 5 MB → full project with `gallery: [{ _id, url }]`. All-or-nothing: if any upload fails, none is kept |
| DELETE | `/client/projects/:id/images/:imageId` | removes one image and its stored file → full project                                                                                                                                                     |

The public project includes `gallery[].url`. Deleting a project deletes its gallery files too.

## Booking (public, no key)

| Method | Path                    | Notes                                                                                                                                                                                                                                                                                               |
| ------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/public/demo-requests` | `{ name, email, phone?, portfolioName, profession?, message?, preferredDemoAt?, timezone?, consent: true }`. Any origin, no cookies, 5/hour per IP, honeypot field `website`. Creates a `new_request` lead only (never a tenant or user). Repeat requests within 30 days are flagged, not rejected. |

### Client invitation (public, no key, no session)

| Method | Path                                | Notes                                                                                                                                             |
| ------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/public/invitations/:token`        | `{ name, email, portfolioName, expiresAt }` for the invitation page                                                                               |
| POST   | `/public/invitations/:token/accept` | Creates the workspace, completes the lead and emails the sign-in details → `{ email, workspaceName, emailed }`. Never returns the password or key |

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
| PATCH  | `/admin/tenants/:id/status`      | `tenants:manage:any`      | `{ status, reason?, publicAccessEnabled? }`. Policy transitions only; a reason is required to suspend/offboard; archiving revokes keys                                                  |
| POST   | `/admin/tenants/:id/keys/rotate` | `tenant:key:rotate`       | `{ reason }` → new token, shown once; old keys stay valid for 24 h                                                                                                                      |

In `GET /admin/leads/:id`, `activities` (an append-only log, newest first) carry `actorName`. `notes` (private and editable) are sorted pinned first, then newest, and carry `authorName`. A lead with the old single `internalNotes` text has it converted into its first note the first time it is read. List and board responses never include activities or notes.

## Legacy routes (deprecated)

Kept only for the pre-v1 frontend. They respond with `Deprecation: true` and the old keys (`projects`, `user`, …). Same validation, permissions and tenant isolation as v1.

| Legacy                                                                                    | Use instead                                                                       |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /project/getall`, `/skill/getall`, `/timeline/getall`, `/softwareapplication/getall` | `GET /public/portfolio/{resource}` (site) or `GET /client/{resource}` (dashboard) |
| `GET /project/get/:id`                                                                    | `GET /public/portfolio/projects/:idOrSlug` or `GET /client/projects/:id`          |
| `POST /{x}/add` · `PUT /{x}/update/:id` · `DELETE /{x}/delete/:id`                        | `POST` · `PATCH` · `DELETE /client/{resource}[/:id]`                              |
| `POST /message/send`                                                                      | `POST /public/contact-messages`                                                   |
| `GET /message/getall` · `DELETE /message/delete/:id`                                      | `GET /client/messages` · `DELETE /client/messages/:id`                            |
| `POST /user/login` · `GET\|POST /user/logout`                                             | `POST /auth/login` · `POST /auth/logout`                                          |
| `GET /user/me` (identity + profile merged)                                                | `GET /auth/me` + `GET /client/portfolio/profile`                                  |
| `GET /user/portfolio`                                                                     | `GET /public/portfolio/profile`                                                   |
| `PUT /user/me/profile/update`                                                             | `PATCH /client/portfolio/profile`                                                 |
| `PUT /user/password/update`                                                               | `PUT /auth/password`                                                              |
| `POST /user/password/forgot` · `PUT /user/password/reset/:token`                          | `POST /auth/password/forgot` · `POST /auth/password/reset/:token`                 |

Legacy public reads without a key are served from `LEGACY_PUBLIC_TENANT_ID`. If it's unset, they fail closed with `INVALID_PORTFOLIO_KEY`.
