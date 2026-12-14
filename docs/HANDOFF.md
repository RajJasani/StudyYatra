# StudyYatra — Handoff

## Completed

- Created [`/docs/PROJECT_BRIEF.md`](./PROJECT_BRIEF.md), [`/docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md), [`/docs/DECISIONS.md`](./DECISIONS.md), and [`/docs/HANDOFF.md`](./HANDOFF.md).
- Initialized Git repository on `main` linked to `https://github.com/RajJasani/StudyYatra.git` (`origin`).
- Scaffolded the `pnpm` monorepo (`pnpm@12.29.0`):
  - `packages/shared`: Shared Zod schemas and types (`ApiErrorResponseSchema`, `HealthResponseSchema`, `ReadinessResponseSchema`, `TicketClassSchema`, `XpActionTypeSchema`) with 3 unit tests.
  - `packages/xp-engine`: Pure TypeScript XP engine (`evaluateXpGrant`, `getTicketClassForKm`) with zero I/O (`types: []` in `tsconfig.json` + ESLint `no-restricted-imports` rule) and 4 unit tests.
  - `apps/api`: Stateless Fastify + TypeScript + Zod + pino API with fail-fast boot env validation (`parseEnv` / `loadEnvOrExit`), Prisma Postgres schema (`platform_settings`), initial SQL migration (`20261214000000_init`), idempotent `prisma/seed.ts`, `/healthz`, `/readyz` (probing Postgres + Redis), global error handler & 404 handler returning `ApiErrorResponse`, and 6 unit/integration tests.
  - `apps/web`: Next.js 14 App Router (`output: "standalone"`), strict TypeScript, Tailwind CSS with StudyYatra palette (`#FFF6E5`, `#FF9F1C`, `#0FA3B1`, `#FFD23F`, `#EF476F`, `#6EC6FF`, `#1D2B53`), `Baloo 2` + `Nunito`, Framer Motion, perforated `TicketCard` + custom SVG doodles, `ErrorBoundary`, themed `not-found` (404) and `error` / `global-error` (500) pages, PWA `manifest.webmanifest`, PNG icons (`192x192`, `512x512`), `sw.js`, and 3 React Testing Library tests.
  - `infra`: `infra/docker-compose.yml` (`postgres`, `redis`, `api`, `web`, `nginx`), `infra/nginx/nginx.conf`, `apps/api/Dockerfile`, `apps/web/Dockerfile`, root `docker-compose.yml` (`include`), and documented `.env.example`.
  - Tooling & CI: ESLint 9 flat config, Prettier, Husky `.husky/pre-commit` (`pnpm lint && pnpm typecheck && pnpm test`), GitHub Actions `.github/workflows/ci.yml`, and root scripts (`setup`, `dev`, `test`, `lint`, `typecheck`, `build`).
- Verified gate: `pnpm lint`, `pnpm typecheck`, `pnpm test` (16/16 passing), and `pnpm build` (all passing), plus verified `node apps/api/dist/server.js` fails fast when `DATABASE_URL`/`REDIS_URL` are missing.

## Decisions

- **GitHub repository:** All project changes are committed and pushed to `https://github.com/RajJasani/StudyYatra` (`origin/main`).
- **Monorepo stack & stateless API (`DEC-004`):** Next.js 14 + Fastify + Prisma/Postgres + Redis + Nginx, with pure zero-I/O `@studyyatra/xp-engine` and consistent `ApiErrorResponse` envelope.
- **Single server-side XP engine:** All XP rules, caps, streak/chai-break calculations, daily limits, and faculty overrides execute exclusively server-side—never in client code.
- **No placeholder/mock code in production paths:** All production handlers, services, and UI views use real persisted logic and domain data.
- **Tests alongside code:** Every feature and rule change ships with automated tests verified by the gate before handoff.

## Open issues

- Local machine does not have Docker Desktop, PostgreSQL, or Redis installed (`docker` in `~/.local/bin/docker` is a shim script, not a Docker daemon), so `docker compose up --build` and live `prisma migrate deploy` / `prisma db seed` against a running Postgres + Redis instance have not been executed locally yet (verify in an environment with Docker/Postgres/Redis running).
- Domain Prisma schema (users, campuses, batches, XP rules, immutable XP ledger, quizzes, streaks, leagues, team battles, audit logs) and application features are intentionally not built yet.

## Next step

1. Design and migrate the StudyYatra Prisma schema (`Campus`, `Student`, `XpRule`, `XpLedgerEntry`, `DailyQuiz`, `Streak`, `League`, `TeamBattle`, `AuditLog`).
2. Implement the complete DB-driven server-side XP engine inside `packages/xp-engine` + API service layer with scripted 10-student and anti-gaming test suites.
