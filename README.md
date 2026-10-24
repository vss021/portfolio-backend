# Portfolio Platform API

A multi-tenant backend for the portfolio service: Express, TypeScript (strict), MongoDB/Mongoose and Zod, organised as a modular monolith with lint-enforced architecture.

## Quick start (local)

Prerequisites: Node ≥ 20, MongoDB running locally (`mongodb://127.0.0.1:27017`).

```bash
cp .env.example .env        # fill in Cloudinary/SMTP (or leave dummy values for local work)
npm install
npm run db:seed             # demo tenant + accounts + publishable key (printed once)
npm run dev                 # http://localhost:4000/api/v1/health
```

Seeded accounts: `client@demo.local` (Client Admin) and `admin@demo.local` (Super Admin), both with password `DemoPassw0rd!`.

```bash
curl -H "X-Portfolio-Key: <printed key>" http://localhost:4000/api/v1/public/portfolio/projects
```

## Quality gate

```bash
npm run check          # typecheck → eslint (type-aware + architecture rules) → prettier → tests
npm run mail:preview   # render every email template to .mail-preview/index.html (sends nothing)
```

## Documentation

|                                                        |                                                                                     |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| [docs/architecture.md](docs/architecture.md)           | Layers, folder map, module anatomy, dependency rules, design decisions              |
| [docs/request-lifecycle.md](docs/request-lifecycle.md) | Middleware pipeline per route family, validation, error lifecycle, rate limits      |
| [docs/data-flow.md](docs/data-flow.md)                 | Data model, tenant context, auth/session, content, media, events & audit, migration |
| [docs/api-reference.md](docs/api-reference.md)         | Endpoints, envelopes, error codes, pagination, legacy → v1 mapping                  |
| [docs/conventions.md](docs/conventions.md)             | Naming, imports, recipes for new modules/content types, testing, scripts            |

## Layout at a glance

```
src/
├── main.ts · app.ts        process lifecycle · Express composition
├── config/                 env (Zod) · database
├── http/                   v1 router (route families) · health · legacy/ (deprecated adapter)
├── modules/                auth · users · tenants · audit · portfolio/{content, profile, projects, …}
├── shared/                 http · rbac · tenancy · database · validation · events · infra · types
├── cli/                    ops commands
└── database/               migrations · seeds
tests/                      setup · support · integration · isolation
docs/                       architecture & API documentation
```
