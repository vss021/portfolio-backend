# Conventions

## Naming

| Thing              | Convention                                                                                                        | Example                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Folders            | kebab-case; modules are plural nouns                                                                              | `software-applications/`, `tenants/`          |
| Files              | kebab-case + role suffix                                                                                          | `tenant-key.service.ts`, `project.schemas.ts` |
| Role suffixes      | `.routes` `.controller` `.service` `.repository` `.model` `.schemas` `.policy` `.middleware` `.resource` `.types` |                                               |
| Values / functions | camelCase                                                                                                         | `tenantService`, `requireTenantAccess`        |
| Types / interfaces | PascalCase; Mongoose document interfaces prefixed `I`                                                             | `TenantContext`, `IProject`                   |
| Constants & enums  | UPPER_SNAKE (`as const` objects)                                                                                  | `TENANT_STATUS`, `PERMISSIONS`                |
| Permissions        | `area:action[:scope]`                                                                                             | `portfolio:write`, `tenants:manage:any`       |
| Events             | `entity.past_tense_verb`                                                                                          | `content.published`, `tenant_key.rotated`     |
| Error codes        | UPPER_SNAKE, stable forever                                                                                       | `TENANT_READ_ONLY`                            |

## Imports

- Use `@/…` (= `src/…`) for anything outside the current module; use `./` inside it.
- Use another module **only** through its index: `import { tenantService } from "@/modules/tenants"`.
- Import order is enforced by `simple-import-sort`: packages, then `@/…`, then relative.
- Use `import { type X }` for types (`consistent-type-imports`).

## Where does this code go?

| I'm writing…                                         | Put it in                                                                    |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| A business rule ("a suspended tenant can't publish") | the module's `*.service.ts` or `*.policy.ts`                                 |
| A database query                                     | the service (via `TenantRepository`/`BaseRepository`) or a `*.repository.ts` |
| Request validation                                   | `*.schemas.ts` (Zod), wired with `validate()` in routes                      |
| A permission check                                   | `authorize(PERMISSIONS.X)` in routes; add new permissions in `shared/rbac`   |
| A side effect another module cares about             | `eventBus.publish(...)` in the service; subscribe in the other module        |
| Something with no business meaning used everywhere   | `shared/`                                                                    |
| A third-party client (email, storage, payments)      | `shared/infra/` adapter with a small interface                               |
| An ops task                                          | `src/cli/` (uses services)                                                   |
| A data fix                                           | `src/database/migrations/NNN-name.ts` (idempotent, `--dry-run`)              |

## Recipe: add a content type (e.g. "certifications")

1. `modules/portfolio/certifications/certification.model.ts`: schema + `tenantScopedPlugin` + `contentPublishingPlugin` + `serializationPlugin`.
2. `certification.schemas.ts`: `create`, `update` (`.partial()`) and `list` (`listQuerySchema([...sortable])`), spreading `contentPublishingFields`.
3. `certification.service.ts`: `createContentService(Model, { label, searchFields, publicSelect, media? })`.
4. `certification.resource.ts`: `{ path: "/certifications", controller: createContentController(...), schemas, files? }`.
5. Add it to `CONTENT_RESOURCES` in `portfolio.routes.ts`. Public **and** client routes now exist.
6. Add it to the `RESOURCES` matrix in `tests/isolation/tenant-isolation.test.ts`. **Required:** no tenant-owned resource ships without isolation tests.

## Recipe: add a module (e.g. "leads")

1. `modules/leads/` with model, schemas, service, controller, routes and `index.ts` (export only what others need).
2. Platform-scoped data → `BaseRepository`; tenant-owned data → `tenantScopedPlugin` + `TenantRepository`.
3. Export routers and mount them in `http/v1.router.ts` under the right family (`/admin` for Super Admin features).
4. Add permissions in `shared/rbac/permissions.ts` and map them to roles in `roles.ts`.
5. Publish domain events for anything auditable.
6. Integration tests: allowed **and** denied paths for every role.

## Error handling

- Throw `ApiError` with a code (`ApiError.notFound("Lead")`, `new ApiError("CONFLICT", "…")`). Never `res.status(...)` from services.
- Wrap async handlers with `asyncHandler`. Never `try/catch` just to forward errors.
- Never leak whether another tenant's record exists: use `NOT_FOUND`.
- Unexpected errors are logged automatically with the request id; don't log and rethrow.

## Logging

- Use `logger` from `@/shared/infra/logger`, never `console` (lint-enforced outside `cli/` and `database/`).
- Include ids, not payloads: `{ requestId, tenantId, userId }`.
- Never log passwords, tokens, full keys, cookies or message bodies.

## Testing

- `npm test` runs Vitest + Supertest against an in-memory MongoDB. Cloudinary and SMTP are mocked in `tests/setup.ts`.
- Fixtures: `tests/support/factories.ts` (`makeTenant`, `loginAs`, `makeSuperAdmin`).
- Every new endpoint needs a success test and a denied test. Every tenant-owned resource goes in the isolation matrix.

## Scripts

| Command                                                                         | What it does                                                         |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `npm run dev`                                                                   | Watch mode (`tsx` + nodemon)                                         |
| `npm run check`                                                                 | typecheck + lint + format check + tests (run before every commit/PR) |
| `npm run lint` / `lint:fix`                                                     | ESLint (type-aware + architecture rules)                             |
| `npm run format`                                                                | Prettier                                                             |
| `npm run build` / `start`                                                       | Compile (`tsc` + `tsc-alias`) / run `dist/main.js`                   |
| `npm run db:seed [-- --reset]`                                                  | Local demo data (refuses in production)                              |
| `npm run db:migrate:tenancy [-- --dry-run]`                                     | Migration 001                                                        |
| `npm run cli:super-admin -- --email … --name …`                                 | Create the platform Super Admin                                      |
| `npm run cli:tenant-key -- --tenant <slug> --issue\|--rotate\|--revoke\|--list` | Publishable keys                                                     |
| `npm run cli:set-role -- --email … --role … [--tenant <slug>]`                  | Change a role                                                        |

## Exceptions (deliberate, configured in ESLint)

- `src/database/**` and `tests/**` may import models directly: they work with data, not through the API.
- `src/cli/**`, `src/database/**` and `src/config/env.ts` may use `console` (terminal output).
