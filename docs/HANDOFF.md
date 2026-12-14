# StudyYatra — Handoff

## Completed

- Created [`/docs/PROJECT_BRIEF.md`](./PROJECT_BRIEF.md), [`/docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md), [`/docs/DECISIONS.md`](./DECISIONS.md), and [`/docs/HANDOFF.md`](./HANDOFF.md).
- Initialized Git repository on `main` linked to `https://github.com/RajJasani/StudyYatra.git` (`origin`).
- Scaffolded the `pnpm` monorepo (`apps/web`, `apps/api`, `packages/shared`, `packages/xp-engine`, `infra`), Husky pre-commit, and GitHub Actions CI.
- **Prisma Domain Schema & Migration (`apps/api/prisma/`):**
  - Modeled all 29 domain entities (`Campus`, `Section`, `User`, `Course`, `Topic`, `Assignment`, `Submission`, `AttendanceRecord`, `TestResult`, `ClubActivity`, `CodingSubmission`, `Question`, `QuizAttempt`, `QuizAnswer`, `XpEvent`, `XpRule`, `Streak`, `FreezeToken`, `Badge`, `UserBadge`, `Quest`, `QuestProgress`, `League`, `LeagueMembership`, `Battle`, `BattleTeam`, `BattleSubmission`, `AuditLog`, `Notification`) plus `PlatformSetting`.
  - Generated PostgreSQL migration [`apps/api/prisma/migrations/20261214124000_domain_schema/migration.sql`](../apps/api/prisma/migrations/20261214124000_domain_schema/migration.sql) and validated via `prisma validate` and `prisma generate`.
  - Enforced append-only `XpEvent` ledger with `UNIQUE (user_id, rule_key, source_type, source_id)`, `ACTIVE`/`VOIDED` status, and leaderboard/daily-cap/faculty-query indexes documented in [`/docs/DECISIONS.md`](./DECISIONS.md) (`DEC-005`).
- **Pure Server-Side XP Engine & Services:**
  - Implemented `award(event, rule, context)` and `computeActiveXpTotal()` in [`packages/xp-engine/src/index.ts`](../packages/xp-engine/src/index.ts) supporting all 8 default rules (`ATTEND_CLASS`, `SUBMIT_ASSIGNMENT`, `DAILY_QUIZ` `15+5*correct`, `BIWEEKLY_TEST` `score%/2`, `CODING_PROBLEM` `10/20/40` max 10/day, `CLUB_DAY`, `STREAK_BONUS` once per 7-day streak, `HELP_PEER` max 3/day).
  - Externalized 6-tier Ticket Class level curve to [`apps/api/config/levels.json`](../apps/api/config/levels.json) + `LEVEL_CURVE_JSON` env override (`loadLevelCurve`).
  - Implemented `XpRulesService` (Postgres + Redis cache + immediate cache invalidation on admin rule updates) and `XpLedgerService` (idempotent XP awards, faculty voiding with `AuditLog`, active-only total summation) in `apps/api/src/services/`.
- **Comprehensive Seed Script (`apps/api/prisma/seed.ts`):**
  - Idempotently seeds 4 campuses, 12 sections, 1 admin, 6 faculty, 200 students with realistic Indian names & railway aliases, 2 courses (`PY101` Python Fundamentals & `DS201` Data Structures) with 12-week syllabi, all 8 `XpRule` rows, badges, sample `en`/`hinglish` questions, attendance, submissions, bi-weekly test results, streaks, freeze tokens, and `XpEvent` history.
- **Tests:** Added unit tests for every rule, every cap, duplicate rejection, voided-event exclusion, Redis cache invalidation on rule updates, and level curve config.

## Decisions

- **GitHub repository:** All project changes are committed and pushed to `https://github.com/RajJasani/StudyYatra` (`origin/main`).
- **Append-only XP ledger & index rationale (`DEC-005`):** Documented all table indexes in [`/docs/DECISIONS.md`](./DECISIONS.md).
- **Config-driven level curve & DB/Redis XP rules (`DEC-006`):** Ticket-class thresholds live in config (`apps/api/config/levels.json` / `LEVEL_CURVE_JSON`), and XP rules live in `xp_rules` with Redis caching and immediate invalidation.

## Open issues

- Local machine does not have Docker Desktop, PostgreSQL, or Redis installed, so `prisma migrate deploy` and `prisma db seed` against a live Postgres instance and Redis pub/sub integration still require verification on a machine/CI runner with Docker/Postgres/Redis running.
- API HTTP endpoints and web UI screens for student profile, daily quiz, leagues, team battles, admin rule editor, and faculty dashboard are not built yet (next steps).

## Next step

1. Build authenticated API routes and web UI for student Rail Pass profile (XP total, level, XP history), admin XP rules editor, and daily quiz flow.
2. Implement Redis-backed weekly Railway Zone leagues, live Station vs Station team battles (< 2s updates), and faculty engagement/silent-student/struggling-topic dashboards.
