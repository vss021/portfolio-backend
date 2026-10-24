# Request lifecycle

What happens to every HTTP request, in order. The order is defined in `src/app.ts` (global stages) and `src/http/v1.router.ts` (per-family stages).

## 1. Global pipeline (every request)

```mermaid
flowchart TD
  A([Incoming request]) --> B["1 · requestContext<br/>assign X-Request-Id, start timer"]
  B --> C["2 · helmet<br/>security headers, CSP default-src 'none'"]
  C --> D["3 · parsing<br/>compression · cookies · JSON ≤100kb · multipart ≤5MB → temp files"]
  D --> E["cleanupTempFiles<br/>(deletes temp files when the response closes)"]
  E --> F["sanitizeInput<br/>strip $-keys, dotted keys, __proto__"]
  F --> G["apiLimiter<br/>300 req / 15 min / IP"]
  G --> H{"4 · route family<br/>(v1.router)"}
  H --> I["family-specific stages<br/>(see §2)"]
  I --> J["controller → service → repository"]
  J --> K(["respond() → JSON envelope"])
  I -. error thrown .-> X["5 · errorHandler<br/>normalize → { success:false, code, message, requestId }"]
  J -. error thrown .-> X
  H -. no route .-> N["notFoundHandler → NOT_FOUND"] --> X
  K --> L(["finish: access log line<br/>method · url · status · latency · requestId · userId · tenantId"])
  X --> L
```

| Stage              | Where                                       | Purpose                                                                                           |
| ------------------ | ------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `requestContext`   | `shared/http/middleware/request-context.ts` | Correlation id (reuses a well-formed incoming `X-Request-Id`), echoes it, logs one line on finish |
| `helmet`           | `app.ts`                                    | Strict headers for a pure JSON API                                                                |
| parsing            | `app.ts`                                    | Small JSON bodies; large payloads only as multipart files on disk                                 |
| `cleanupTempFiles` | `shared/http/middleware/upload.ts`          | Uploaded temp files never accumulate, whether the request succeeds or fails                       |
| `sanitizeInput`    | `shared/http/middleware/security.ts`        | Defence in depth against NoSQL operator injection and prototype pollution                         |
| `apiLimiter`       | `shared/http/middleware/rate-limit.ts`      | Baseline per-IP rate limit                                                                        |

## 2. Route families

`v1.router.ts` mounts each family with its own policy:

| Family    | CORS                           | CSRF guard     | Tenant context from                               | Cache-Control                                          |
| --------- | ------------------------------ | -------------- | ------------------------------------------------- | ------------------------------------------------------ |
| `/health` | any origin                     | –              | –                                                 | default                                                |
| `/public` | **any origin, no credentials** | – (no cookies) | `X-Portfolio-Key` → `resolvePublicTenant`         | `public, max-age=60` + `Vary: X-Portfolio-Key, Origin` |
| `/auth`   | allowlist + credentials        | `originGuard`  | –                                                 | `private, no-store`                                    |
| `/client` | allowlist + credentials        | `originGuard`  | session → `requireTenantAccess`                   | `private, no-store`                                    |
| legacy    | allowlist + credentials        | `originGuard`  | session, else key, else `LEGACY_PUBLIC_TENANT_ID` | per route                                              |

### 2.1 Public read: `GET /api/v1/public/portfolio/projects`

```mermaid
sequenceDiagram
  autonumber
  participant FE as Portfolio site
  participant R as resolvePublicTenant
  participant K as tenantKeyService
  participant T as tenantService
  participant L as publicKeyLimiter
  participant C as content controller
  participant S as content service
  participant DB as MongoDB

  FE->>R: GET /public/portfolio/projects<br/>X-Portfolio-Key: pk_…
  R->>K: verify(token)
  K-->>K: 30s cache hit? else find by keyId,<br/>constant-time hash compare, status/expiry
  K-->>R: { tenantId, keyId, allowedOrigins } or null (→ 401)
  R->>R: Origin allowed for this key? (else 403)
  R->>T: getAccessState(tenantId)
  T-->>R: publiclyVisible? (else 404, same for every reason)
  R->>L: req.tenantContext = { tenantId, source: "publishable_key" }
  L->>C: 600 req/min per key
  C->>S: list(ctx, query, { publicOnly: true })
  S->>DB: find({ tenantId, status:"published", …search })<br/>.select(publicSelect).lean() + countDocuments
  DB-->>S: items, total
  S-->>C: { items, meta }
  C-->>FE: 200 { success, data, meta }  (Cache-Control public, Vary: X-Portfolio-Key)
```

### 2.2 Client write: `POST /api/v1/client/projects` (multipart with `projectBanner`)

```mermaid
sequenceDiagram
  autonumber
  participant D as Dashboard
  participant G as originGuard
  participant A as authenticate
  participant Z as authorize(portfolio:write)
  participant TA as requireTenantAccess("write")
  participant V as validateFiles + validate(body)
  participant C as controller
  participant S as projectService
  participant M as mediaStorage
  participant DB as MongoDB
  participant E as eventBus → audit

  D->>G: POST + cookie, Origin: dashboard
  G->>A: Origin is allowlisted (else 403 ORIGIN_NOT_ALLOWED)
  A->>A: verify JWT (issuer, audience, HS256, expiry)
  A->>DB: user role / tenantId / isActive / passwordChangedAt
  A->>Z: req.user = { id, role, tenantId }
  Z->>TA: role grants portfolio:write (else 403)
  TA->>DB: tenant status → policy.dashboardWrite? (else 403 TENANT_READ_ONLY)
  TA->>V: req.tenantContext = { tenantId, source: "session" }
  V->>C: file type/size OK; body parsed by Zod (unknown keys stripped)
  C->>S: create(ctx, body, actor, file)
  S->>S: prepareCreate → unique slug within tenant
  S->>M: upload → tenants/<tenantId>/projects/…
  S->>DB: create({ …body, tenantId: ctx.tenantId, projectBanner })
  alt DB write fails
    S->>M: remove uploaded asset (rollback)
  end
  S->>E: content.published (if status = published)
  S-->>C: created item (dashboard projection)
  C-->>D: 201 { success, message, data }
```

### 2.3 Legacy route: `GET /api/v1/project/getall`

`optionalAuthenticate` → if the session belongs to a Client Admin, `requireTenantAccess("read")` (drafts included); otherwise `resolvePublicTenant({ allowLegacyDefault: true })` (key, or the configured fallback tenant). It then runs the **same** controller as `/client/projects` or `/public/portfolio/projects`, and `legacyShape({ list: "projects" })` rewrites `{ data }` to `{ projects }`. The response carries a `Deprecation: true` header.

## 3. Validation stage

`validate({ params, query, body })` (`shared/http/middleware/validate.ts`):

1. Parses each part with its Zod schema: trims, coerces multipart strings, applies defaults.
2. **Replaces** `req.params/query/body` with the parsed output, so handlers only see whitelisted fields. This is what blocks mass assignment (`role`, `tenantId`, `status` where not allowed).
3. Collects every issue and fails with `VALIDATION_FAILED`, listing all field errors.

`validateFiles({ field: { kind, required, maxSizeMB } })` checks presence, MIME type and size before any upload happens.

## 4. Error lifecycle

```mermaid
flowchart LR
  T["throw ApiError / library error<br/>(anywhere)"] --> AH["asyncHandler<br/>catches rejected promise"] --> N["errorHandler.normalize()"]
  N -->|ApiError| O["operational → its code/status"]
  N -->|Mongoose ValidationError| V["VALIDATION_FAILED + field errors"]
  N -->|CastError| V
  N -->|Mongo 11000| CF["CONFLICT"]
  N -->|bad JSON / too large| BR["BAD_REQUEST / PAYLOAD_TOO_LARGE"]
  N -->|anything else| I["INTERNAL (bug) → logged with stack;<br/>generic message in production"]
  O & V & CF & BR & I --> R["{ success:false, code, message, errors?, requestId }"]
```

- **Operational errors** (expected: invalid input, not found, forbidden) are not logged as errors; the access log line records the 4xx.
- **Non-operational errors** (bugs) are logged with stack and request id. In production the client sees only `"Something went wrong…"` plus the `requestId` to quote to support.
- Clients branch on `code`, never on `message`. Codes and statuses are in [api-reference.md](api-reference.md#error-codes).

## 5. Response envelopes

```jsonc
// success (respond())
{ "success": true, "message": "Project added successfully!", "data": { … }, "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3, "hasNextPage": true, "hasPrevPage": false } }

// error (errorHandler)
{ "success": false, "code": "VALIDATION_FAILED", "message": "Title is required.", "errors": [{ "field": "body.title", "message": "Title is required." }], "requestId": "3f2c…" }
```

## 6. Rate limits

| Limiter            | Scope                                        | Limit                         |
| ------------------ | -------------------------------------------- | ----------------------------- |
| `apiLimiter`       | per IP, all `/api`                           | 300 / 15 min                  |
| `authLimiter`      | per IP: login, forgot, reset (failures only) | 10 / 15 min                   |
| `publicKeyLimiter` | per publishable key, all IPs                 | 600 / min                     |
| `contactLimiter`   | per tenant + IP                              | 5 / hour                      |
| account lockout    | per account (auth service)                   | 5 failed logins → 15 min lock |

The limiter store is in-memory (per process). Switch to a shared store before running multiple instances.

## 7. Process lifecycle

`main.ts`: connect to MongoDB → build the app → listen. On `SIGTERM`/`SIGINT` it stops accepting connections, drains in-flight requests, closes MongoDB and exits; a 10 s timer forces exit if draining hangs. Unhandled rejections and uncaught exceptions are logged and trigger the same graceful shutdown with exit code 1 (the process manager restarts it). `keepAliveTimeout` (65 s) exceeds typical load-balancer idle timeouts to avoid sporadic 502s.
