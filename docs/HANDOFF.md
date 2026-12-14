# StudyYatra — Handoff

## Completed

- Created [`/docs/PROJECT_BRIEF.md`](./PROJECT_BRIEF.md), [`/docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md), [`/docs/DECISIONS.md`](./DECISIONS.md), and [`/docs/HANDOFF.md`](./HANDOFF.md).
- Scaffolded the `pnpm` monorepo (`apps/web`, `apps/api`, `packages/shared`, `packages/xp-engine`, `infra`), Husky pre-commit, and GitHub Actions CI.
- Implemented the 29-model Prisma schema + PostgreSQL migrations, pure server-side XP engine (`award`), config-driven 6-tier Ticket Class curve, Redis-cached `XpRulesService`, append-only `XpLedgerService`, and idempotent 200-student seed script.
- **End-to-End Authentication, RBAC & Onboarding (`DEC-007`):**
  - Updated Prisma schema + migration [`20261214130000_auth_rbac`](../apps/api/prisma/migrations/20261214130000_auth_rbac/migration.sql) with `password_hash`, `email_verified_at`, `google_sub`, `onboarding_completed`, `failed_login_attempts`, `locked_until`, `FacultySection`, `EmailAllowlist`, and `AuthToken`.
  - Built `argon2id` password hashing, single-use SHA-256 verification/reset tokens, `SmtpMailer` (`nodemailer`) + `LoggingMailer`, domain + `EmailAllowlist` enforcement, Redis `SessionStore` with rotation & full reset revocation, Redis `RateLimitStore` (`429`) & exponential backoff account lockout (`423`), CSRF protection (`sy_csrf` + `x-csrf-token`), `helmet` + CORS allowlist.
  - Implemented default-deny RBAC middleware (`registerDefaultDenyAuthGuard`, `requireRole`, `assertFacultySectionAccess`) across `/auth/*`, `/me`, `/campuses`, `/onboarding`, `/sections/:sectionId/roster`, and `/admin/allowlist`.
  - Built Auth.js v5 (`apps/web/src/auth.ts`) Google OAuth + HMAC-signed `/api/auth/bridge` and same-origin `/api/sy/[...path]` API proxy.
  - Built StudyYatra-themed `/login`, `/signup`, `/forgot-password`, and `/onboarding` pages inside an animated `StationScene` (train rolling in on load via Framer Motion, respecting `prefers-reduced-motion`).
  - Added unit, integration, and Playwright E2E tests (`apps/api/src/services/auth.test.ts`, `apps/web/src/components/StationScene.test.tsx`, `e2e/auth.spec.ts`).

## Decisions

- **GitHub repository:** All project changes are committed and pushed to `https://github.com/RajJasani/StudyYatra` (`origin/main`).
- **Auth & Default-Deny RBAC (`DEC-007`):** Shared Redis sessions via `httpOnly` cookies for both Email+Password and Google OAuth (Auth.js bridge), with strict `FACULTY` section scoping via `FacultySection`.

## Open issues

- Local machine does not have Docker Desktop, PostgreSQL, or Redis installed, so `prisma migrate deploy` and `prisma db seed` against a live Postgres + Redis stack have not been run locally yet (unit/integration and Playwright E2E tests ran against in-memory Postgres/Redis adapters and a local OIDC test server).
- Feature routes and dashboards (student Rail Pass XP profile, daily quiz UI/API, weekly leagues, team battles, faculty dashboard, admin XP rule UI) are next to build on top of this auth & XP engine foundation.

## Next step

1. Build the student Rail Pass profile (`/profile` + `GET /xp/me`), admin XP rule management UI/API (`GET/PATCH /admin/xp-rules`), and faculty XP voiding endpoint (`POST /faculty/xp-events/:id/void`).
2. Implement the Daily Quiz flow (3–5 syllabus-week questions, `en`/`hi`/`hinglish`, rate limits, copy-paste & response-time anti-gaming telemetry).
