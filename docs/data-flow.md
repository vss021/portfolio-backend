# Data model & data flow

## 1. Data model

```mermaid
erDiagram
  TENANT ||--o{ USER : "client_admin belongs to"
  TENANT ||--o{ TENANT_KEY : "publishable keys"
  TENANT ||--|| PORTFOLIO_PROFILE : "exactly one"
  TENANT ||--o{ PROJECT : owns
  TENANT ||--o{ SKILL : owns
  TENANT ||--o{ TIMELINE : owns
  TENANT ||--o{ SOFTWARE_APPLICATION : owns
  TENANT ||--o{ MESSAGE : receives
  TENANT ||--o{ AUDIT_EVENT : "tenant-level events"
  USER ||--o{ AUDIT_EVENT : "actor of"

  TENANT {
    ObjectId _id
    string name
    string slug UK
    enum status "provisioning|active|suspended|offboarding|archived"
    bool publicAccessEnabled
    object settings "contactFormEnabled"
  }
  USER {
    ObjectId _id
    string email UK "global login identity"
    string password "bcrypt, select:false"
    enum role "super_admin|client_admin"
    ObjectId tenantId "required iff client_admin"
    bool isActive
    date passwordChangedAt "revokes older JWTs"
  }
  TENANT_KEY {
    string keyId UK "public lookup handle"
    ObjectId tenantId
    string keyHash "sha256, select:false"
    enum status "active|rotated|revoked"
    date expiresAt "grace window after rotation"
    string[] allowedOrigins
  }
  PORTFOLIO_PROFILE {
    ObjectId tenantId UK
    string fullName
    string aboutMe
    media avatar
    media resume
    bool showContactDetails
  }
  PROJECT {
    ObjectId tenantId
    string slug "unique per tenant"
    enum status "draft|published"
    number sortOrder
    media projectBanner
  }
  MESSAGE {
    ObjectId tenantId
    string senderName
    string subject
    bool isRead
  }
  AUDIT_EVENT {
    string action
    ObjectId actorUserId
    ObjectId tenantId
    enum outcome "success|failure"
    string requestId
  }
```

**Scoping:**

- **Platform-scoped collections:** `users`, `tenants`, `tenantkeys`, `auditevents`. Accessed with `BaseRepository` or the model inside its module.
- **Tenant-owned collections:** `portfolioprofiles`, `projects`, `skills`, `timelines`, `softwareapplications`, `messages`.
  - Required, immutable `tenantId`.
  - Fail-closed query guard (queries without a tenant filter throw).
  - Compound indexes led by `tenantId`.
  - Accessed only via `TenantRepository`.

**Content index shapes** (from `contentPublishingPlugin`):

- `{ tenantId, status, sortOrder, createdAt }` serves public lists.
- `{ tenantId, createdAt }` serves dashboard lists.

## 2. Establishing tenant context

Every tenant-owned read or write needs a `TenantContext`. There are exactly two trusted ways to get one:

```mermaid
flowchart LR
  subgraph Public["Public caller"]
    K["X-Portfolio-Key: pk_<keyId>_<secret>"]
  end
  subgraph Dashboard["Dashboard user"]
    S["session cookie (JWT)"]
  end
  K --> RPT["resolvePublicTenant<br/>key valid? origin allowed?<br/>tenant publicly visible?"]
  S --> AU["authenticate<br/>JWT valid? user active?<br/>token newer than password change?"] --> RTA["requireTenantAccess(read|write)<br/>user has tenantId?<br/>tenant status allows mode?"]
  RPT --> CTX1["{ tenantId, source: publishable_key }<br/>→ drafts hidden, public projection"]
  RTA --> CTX2["{ tenantId, source: session }<br/>→ drafts visible, dashboard projection"]
```

Request bodies, query strings and custom headers (`X-Tenant-Id`) are **never** used to pick a tenant. The isolation tests send forged values in all three and assert they are ignored.

### Tenant status policy (`modules/tenants/tenant.policy.ts`)

| Status       |   Dashboard read   | Dashboard write |         Public read         |
| ------------ | :----------------: | :-------------: | :-------------------------: |
| provisioning |         ✅         |       ✅        |             ❌              |
| active       |         ✅         |       ✅        | ✅ if `publicAccessEnabled` |
| suspended    |         ✅         |       ❌        | ✅ if `publicAccessEnabled` |
| offboarding  |         ✅         |       ❌        |             ❌              |
| archived     | ❌ (login blocked) |       ❌        |             ❌              |

## 3. Authentication & session flow

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant API as authService
  participant US as userService
  participant TS as tenantService
  participant E as eventBus

  U->>API: POST /auth/login { email, password }
  API->>US: findForLogin(email) (+password, lockout fields)
  alt unknown email
    API->>API: bcrypt.compare against a dummy hash (equal timing)
    API->>E: auth.login failure (unknown_email)
    API-->>U: 401 "Invalid email or password."
  else wrong password
    API->>US: recordLoginFailure (5th failure → lockUntil +15 min)
    API->>E: auth.login failure (bad_password)
    API-->>U: 401 same message
  else ok
    API->>TS: tenant archived? → reject
    API->>US: recordLoginSuccess (reset counter, lastLoginAt)
    API->>E: auth.login success
    API-->>U: 200 user view + Set-Cookie token (httpOnly, SameSite, Secure in prod)
  end
```

- **Every authenticated request** re-reads `role`, `tenantId`, `isActive` and `passwordChangedAt` from MongoDB, so demotions, deactivation and password changes take effect immediately. The JWT is never trusted for authorization data.
- **Password change** sets `passwordChangedAt`. Tokens issued earlier are rejected, and the caller gets a fresh cookie.
- **Password reset**: the user receives a 32-byte random token by email. Only its SHA-256 hash is stored, it expires after 15 minutes, and it can be used once. The forgot-password endpoint always responds the same way, so it never reveals whether an account exists.

## 4. Content write flow (projects, skills, timelines, software applications)

```mermaid
flowchart TD
  A["validated body + optional file"] --> B["prepareCreate / prepareUpdate hook<br/>(slug generation, nested fields)"]
  B --> C{"has media field<br/>and file?"}
  C -- no --> D["TenantRepository.create/updateById<br/>(tenantId from context)"]
  C -- yes --> U["mediaStorage.upload → tenants/&lt;tenantId&gt;/&lt;kind&gt;/…"]
  U --> W["TenantRepository write"]
  W -- fails --> RB["remove the new upload (rollback)"] --> X(["error"])
  W -- ok --> OLD["remove the OLD file (update only)<br/>best-effort, after the DB is consistent"]
  D --> P
  OLD --> P{"status changed?"}
  P -- "→ published" --> E1["event content.published (+ publishedAt)"]
  P -- "→ draft" --> E2["event content.unpublished"]
  P -- no --> R
  E1 --> R(["re-read with dashboard projection → response"])
  E2 --> R
```

Every create also emits `content.created`, and every update that changes more than the status emits `content.updated`. Metadata is `{ resource }` only, never the payload.

**Ordering:** `PUT /client/{resource}/order` with `{ ids }` checks that every id belongs to the session tenant (one count query), then writes `sortOrder = position` for all of them in one tenant-scoped `bulkWrite` (`TenantRepository.bulkSetByIds`). Any foreign or unknown id → 404 and nothing is written. Lists sorted by `sortOrder` (the public default) break ties on `createdAt` descending.

The ordering **upload → write DB → delete old** guarantees the database never points at a missing file. The worst case is an orphaned asset, never a broken record. Deletes refuse any `public_id` under another tenant's prefix.

**Visibility rules:**

| Caller                           | Sees drafts | Projection                                                                                |
| -------------------------------- | :---------: | ----------------------------------------------------------------------------------------- |
| Client Admin (`source: session`) |     ✅      | everything except `__v`, `tenantId`                                                       |
| Public / legacy fallback         |     ❌      | per-resource allowlist (`publicSelect`): no `tenantId`, no `status`, no media `public_id` |

## 5. Public profile & contact messages

- `GET /public/portfolio/profile` returns the allowlisted profile. `contactEmail` and `phone` are included only if the owner set `showContactDetails`. It also returns `contactFormEnabled`, so the site can hide a form that would be refused.
- The Client Admin turns the form on or off with `PATCH /client/tenant/settings` (audited `tenant.settings_updated`).
- `POST /public/contact-messages`:
  1. The tenant comes from the key, and the tenant's `settings.contactFormEnabled` is checked (`403` when off).
  2. A **honeypot** field (`website`): if filled, the message is silently dropped but the response is identical, so bots learn nothing.
  3. Rate-limited per tenant and per IP. Message bodies are never logged.

## 6. Events & audit

```mermaid
flowchart LR
  subgraph Publishers
    auth["authService<br/>auth.login · auth.password_*"]
    content["content service<br/>content.created · updated · published · unpublished · deleted · reordered"]
    profile["profileService<br/>portfolio_profile.updated"]
    msg["messageService<br/>message.marked_read · marked_unread · deleted"]
    keys["tenantKeyService<br/>tenant_key.issued · rotated · revoked · origins_updated"]
    tenants["tenant services<br/>tenant.status_changed · settings_updated"]
    leads["leadService<br/>lead.* (no tenantId)"]
    cli["CLI<br/>user.role_changed · super_admin_bootstrapped"]
  end
  bus(("eventBus"))
  auth & content & profile & msg & keys & tenants & leads & cli --> bus
  bus --> audit["audit subscriber → AuditEvent (append-only)"]
  bus -.-> future["future: notifications, webhooks, usage metering"]
```

Each audit record contains:

- `action` and `outcome`
- the actor and actor type
- `tenantId` (if any) and the target
- `requestId`, which joins the record to the access log
- an allowlisted `metadata` object

Update and delete operations on `AuditEvent` throw. Passwords, tokens, full keys and message bodies are never recorded.

**Reading the log** (`modules/audit/audit.query.ts`): one aggregation per page (`$match` → `$sort createdAt desc` → `$skip/$limit` → `$lookup` of the actor in `users`, and for the admin view the tenant in `tenants`), plus a `countDocuments`. Super Admins read everything (`GET /admin/audit-events`). Client Admins read only their tenant's events (`GET /client/audit-events`): the tenant comes from the session, `lead.*`, `user.*`, `platform.*` and `cli.*` actions are excluded, and `ip`/`userAgent`/`requestId` are stripped from metadata. There is no retention policy yet, and an unfiltered admin query sorts without a dedicated `createdAt` index (fine at current volume; add one before the collection grows large).

## 7. Publishable keys

- **Format:** `pk_<16-hex keyId>_<48-hex secret>`. Only `sha256(token)` is stored, and the token is shown once.
- **Verification:**
  1. Parse the `keyId` out of the token.
  2. Look it up, then do a constant-time hash compare.
  3. Check status: `active`, or `rotated` and still inside its grace window.
  4. Cache the result (including negatives) for 30 s. This bounds revocation latency across instances.
- **Rotation** marks existing keys `rotated`, valid for 24 h, and issues a new one that **inherits the allowed origins** of the keys it replaces, so rotating never widens access to "any site". Admin rotation of an unknown tenant is a 404. **Revocation** takes effect immediately on the current instance.
- **History:** key listings return the newest 20 keys.

## 8. Migration 001 and the dev seed

`npm run db:migrate:tenancy` converts the original single-owner database:

1. Find the owner account.
2. Create tenant #1.
3. Set `tenantId`, `status` (from the legacy `isPublished`), `sortOrder` and `publishedAt` on all content and messages.
4. Backfill project slugs, unique per tenant.
5. Copy the profile out of the owner's `User` document into `PortfolioProfile`.
6. Make the owner `client_admin`.
7. Issue the first publishable key.
8. Create indexes.

The migration is idempotent (re-runs only touch unmigrated documents), non-destructive (legacy fields are kept, so the old build still works), and supports `--dry-run`.

`npm run db:seed` (refuses in production) creates a `demo` tenant with published and draft content, a Client Admin, a Super Admin and a key, for local development. `--reset` recreates it.

## 9. Onboarding: booking → lead lifecycle → client invitation → provisioning

```mermaid
stateDiagram-v2
  [*] --> new_request: POST /public/demo-requests
  new_request --> contacted: contact note required
  contacted --> demo: demo.scheduledAt required
  demo --> approved: demo.status = completed
  approved --> completed: client accepts the invitation (only way)
  new_request --> on_hold
  contacted --> on_hold
  demo --> on_hold
  approved --> on_hold
  new_request --> no_response
  contacted --> no_response
  demo --> no_response
  on_hold --> contacted: resume to stageBeforePause
  no_response --> contacted: resume
  new_request --> rejected
  contacted --> rejected
  demo --> rejected
  on_hold --> rejected
  no_response --> rejected
  approved --> cancelled
  completed --> [*]
  rejected --> [*]
  cancelled --> [*]
```

- **Exits:** every open stage can also go to `cancelled`. Entering `on_hold`, `no_response`, `rejected` or `cancelled` requires a reason. A paused lead resumes only to `stageBeforePause`, and resuming skips that stage's entry checks because the data was already recorded. Resuming clears the pause's `closedReason`.
- **Growth bounds:** at most 500 notes per lead (the 501st is refused with 409); the activity timeline keeps the newest 1000 entries (`$push` with `$slice`), so system-written activities never fail.
- **Booking** creates only a lead (platform-scoped, no tenant). It stores the consent version, timezone and request id. A submission from an email seen in the last 30 days is flagged `possible_duplicate`.
- **Every transition** is:
  1. validated server-side against `lead.policy.ts`;
  2. appended to the lead's `activities` with the actor;
  3. published as `lead.stage_changed`, which the audit subscriber records.
- **Invitation**: entering `approved` creates a one-time token (32 random bytes; only its SHA-256 is stored in `lead.invitation`, valid 14 days) and emails an _Accept invitation_ link to `DASHBOARD_URL/invite/<token>`.
  - An admin can resend it (`POST /admin/leads/:id/invitation`); a new token replaces the old one.
  - Pausing or cancelling the lead makes the link unusable.
  - **Admins cannot complete a lead**: there is no provisioning route and `completed` is not a stage transition.
- **Provisioning** happens when the client accepts (`POST /public/invitations/:token/accept` with `{ password }`, validated against the password policy before anything is claimed). The acceptance is claimed atomically first (`invitation.acceptedAt`), so a double click cannot run it twice; the claim is released if provisioning fails.
  1. Create the tenant, named after the portfolio, with a free slug (`jane-designs`, then `jane-designs-2`, …) and `status: "provisioning"`. `approvedLeadId` is unique, so a retry cannot create a second workspace.
  2. Create the Client Admin with the password the client chose.
  3. Create the initial portfolio profile.
  4. Issue a publishable key.
  5. Set the lead to `completed` and record `tenantId`.

  If any step fails, everything created so far is removed. This compensation replaces a transaction, because a standalone local MongoDB doesn't support multi-document transactions. No credentials are ever emailed. The publishable key is never shown at provisioning; the client rotates it on Site connection (or a Super Admin on the Tenants page) to get a token.

- **Emails to the prospect** (`modules/leads/lead.notifications.ts` → `src/mail`):

  | Trigger                                                              | Template                   | Content                                                                             |
  | -------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------- |
  | Lead enters `demo`                                                   | `demo-scheduled`           | Date and time in the prospect's zone, meeting link, Join button                     |
  | Demo time or link changed while in `demo` (`PATCH /admin/leads/:id`) | `demo-scheduled` (updated) | Same, headed "Your demo has been updated"                                           |
  | Lead enters `approved` (or the invitation is resent)                 | `lead-approved`            | Confirmation, **Accept invitation** button, expiry date, next steps                 |
  | Client accepts the invitation                                        | `workspace-ready`          | Sign-in email (no password), button to `DASHBOARD_URL/login`, getting-started steps |
  - Emails are sent after the change is saved. A mail failure never blocks or rolls back the stage change or provisioning.
  - Each outcome is added to the lead's activity timeline: "Demo invitation emailed to …" or "… could not be emailed …". Accepting also returns `emailed: boolean`, so the invitation page can tell the client whether to expect the email.
  - Resuming a paused lead does not send anything.
  - Logs never contain recipients, bodies or passwords.

- **Go-live**: the client edits content while the tenant is `provisioning`, with the public site hidden. The Super Admin then activates it via `PATCH /admin/tenants/:id/status`.
