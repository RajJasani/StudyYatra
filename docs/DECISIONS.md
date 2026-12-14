# StudyYatra — Architecture & Product Decisions

## Foundational Rules (Standing Constraints)

1. **Context first:** Every work session must read `docs/PROJECT_BRIEF.md`, `docs/DESIGN_SYSTEM.md`, and `docs/HANDOFF.md` before making changes.
2. **Production code integrity:** Never write placeholder or mock code in production paths.
3. **Single server-side XP engine:** All XP computation, caps, streak/freeze logic, league points, and faculty voiding live in one server-side engine backed by admin-configurable rules stored in the database—never in client code.
4. **Tests with code:** Write tests alongside implementation code, never deferred until after.
5. **Verification & handoff:** End every work session by running the project gate commands and updating `docs/HANDOFF.md`.
6. **Version control & GitHub sync:** Commit all changes and push every update to `https://github.com/RajJasani/StudyYatra` (`origin`, branch `main`).

---

## Decision Log

### DEC-001: Project Brief & Economy Locked

- **Status:** Accepted
- **Summary:** StudyYatra principles, 9 must-have features, stretch goals, exact XP economy values/caps, design rules (verifiable sources, no negative points for absence, no public shaming, weekly/monthly leaderboard resets, opt-out without feature loss, logged faculty overrides), scale targets (1,000+ students / 4 campuses; 300 simultaneous team-battle submitters with < 2s scoreboard updates; 100/300/500 concurrent load tests), and testing evidence requirements are locked in [`docs/PROJECT_BRIEF.md`](./PROJECT_BRIEF.md).

### DEC-002: Visual Theme & Design System Locked

- **Status:** Accepted
- **Summary:** StudyYatra adopts the Indian Railway train-journey metaphor (`General → Sleeper → 3AC → 2AC → 1AC → Rajdhani`), warm light-first palette (`#FFF6E5`, `#FF9F1C`, `#0FA3B1`, `#FFD23F`, `#EF476F`, `#6EC6FF`, `#1D2B53`), `Baloo 2` + `Nunito` fonts, perforated ticket cards, thick rounded borders with hard offset shadows, doodle icons, and sticker badges. Purple-blue gradients, glassmorphism, generic stock illustrations, and lorem ipsum are strictly forbidden. See [`docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md).

### DEC-003: GitHub Repository Remote Locked

- **Status:** Accepted
- **Summary:** All changes must be committed to Git on `main` and pushed to `https://github.com/RajJasani/StudyYatra.git` (`origin`).

### DEC-004: Monorepo Stack & Stateless Runtime Architecture

- **Status:** Accepted
- **Summary:**
  - **Workspace:** `pnpm` monorepo with `/apps/web` (Next.js 14 App Router, strict TypeScript, Tailwind CSS, Framer Motion, PWA manifest + service worker), `/apps/api` (Fastify, Zod via `fastify-type-provider-zod`, pino logging, Prisma + Postgres, `ioredis`), `/packages/shared` (Zod schemas & shared types), `/packages/xp-engine` (pure TypeScript XP engine, zero I/O enforced by `tsconfig` and ESLint), and `/infra` (Docker Compose for `postgres`, `redis`, `api`, `web`, and `nginx` reverse proxy, included by root `docker-compose.yml`).
  - **Stateless API:** Zero in-memory user sessions; all shared state resides in PostgreSQL/Redis so API replicas scale horizontally behind Nginx.
  - **Gate Commands:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` (enforced via Husky `.husky/pre-commit` and `.github/workflows/ci.yml`).

### DEC-005: Append-Only XP Ledger Schema & Index Design

- **Status:** Accepted
- **Summary:** All 29 core domain tables (`Campus`, `Section`, `User`, `Course`, `Topic`, `Assignment`, `Submission`, `AttendanceRecord`, `TestResult`, `ClubActivity`, `CodingSubmission`, `Question`, `QuizAttempt`, `QuizAnswer`, `XpEvent`, `XpRule`, `Streak`, `FreezeToken`, `Badge`, `UserBadge`, `Quest`, `QuestProgress`, `League`, `LeagueMembership`, `Battle`, `BattleTeam`, `BattleSubmission`, `AuditLog`, `Notification`) are defined in `apps/api/prisma/schema.prisma`.
- **Append-Only Ledger & Idempotency:** `xp_events` is append-only (`ACTIVE` or `VOIDED` via faculty override with `void_reason` and `voided_by`); a student's canonical XP total is `SUM(amount)` over `ACTIVE` rows.
- **Index Rationale:**
  - `xp_events(user_id, rule_key, source_type, source_id)` (**UNIQUE**): Enforces strict idempotency so the same real-world action can never award XP twice even under concurrent requests.
  - `xp_events(user_id, status, created_at)`: Covers student profile XP totals (`WHERE user_id = ? AND status = 'ACTIVE'`), XP history timelines, and voiding exclusion.
  - `xp_events(user_id, rule_key, status, created_at)`: Covers per-day cap lookups (e.g., max 10 coding problems/day, max 3 peer helps/day, once/day quiz) over the UTC/IST day window.
  - `xp_events(status, created_at, user_id)`: Supports weekly/monthly campus and batch leaderboard aggregations over `ACTIVE` events within a reset window.
  - `xp_events(rule_key, created_at)`: Powers admin anti-gaming XP spike audits per rule.
  - `users(section_id, role)`, `users(campus_id, role)`, `users(opt_out_leaderboard, campus_id)`: Supports section/campus rosters, team battle eligibility, and leaderboard opt-out filtering.
  - `users(role, last_active_at)`: Powers the faculty dashboard alert for students silent for 5+ days (`role = 'STUDENT' AND last_active_at < threshold`).
  - `sections(campus_id)`, `courses(faculty_id)`, `topics(course_id, week_number)`, `assignments(course_id, due_at)`: Supports faculty syllabus, week-topic quiz selection, and assignment views.
  - `attendance_records(user_id, course_id, session_date)` (**UNIQUE**) & `(course_id, session_date, present)` & `(user_id, session_date)`: Enforces single official attendance per class session and powers faculty engagement rates.
  - `submissions(assignment_id, user_id)` (**UNIQUE**) & `(assignment_id, on_time, submitted_at)` & `(user_id, submitted_at)`: Prevents duplicate assignment XP and powers faculty on-time submission tracking.
  - `test_results(user_id, course_id, test_code)` (**UNIQUE**) & `(course_id, test_date)` & `(user_id, test_date)`: Enforces single official bi-weekly test record and faculty score analytics.
  - `club_activities(user_id, club_name, activity_date)` (**UNIQUE**) & `(user_id, activity_date, verified)`: Prevents duplicate club-day claims.
  - `coding_submissions(user_id, platform, external_problem_id)` (**UNIQUE**) & `(user_id, verified, submitted_at)`: Blocks duplicate problem claims across LeetCode/Codeforces/GitHub and accelerates daily cap checks.
  - `questions(topic_id, status, language, difficulty)`: Enables fast daily quiz assembly filtering by syllabus week topics, `APPROVED` status, and `en`/`hi`/`hinglish` language.
  - `quiz_attempts(user_id, quiz_date)` (**UNIQUE**) & `(quiz_date, course_id)`: Enforces once-per-day daily quiz attempts and daily participation counts.
  - `quiz_answers(attempt_id, question_id)` (**UNIQUE**), `(question_id, is_correct)`, `(user_id, answered_at)`: Powers faculty "struggling topics" accuracy aggregation and anti-gaming response-time anomaly detection.
  - `streaks(user_id)` (**UNIQUE**) & `(current_streak DESC)`, `freeze_tokens(user_id, used_at)`: Fast streak updates, chai-break freeze lookups, and streak bonus cycle checks.
  - `leagues(week_start, tier, bracket_number)` (**UNIQUE**) & `(week_start, tier)`, `league_memberships(league_id, user_id)` (**UNIQUE**) & `(league_id, weekly_xp DESC)` & `(user_id, joined_at)`: Fast weekly ~20-student bracket standings and promotion/relegation resets.
  - `battles(status, starts_at, ends_at)`, `battle_teams(battle_id, team_key)` (**UNIQUE**) & `(battle_id, total_xp DESC)`, `battle_submissions(battle_id, user_id, source_type, source_id)` (**UNIQUE**) & `(battle_id, battle_team_id, created_at)`: Supports live Station vs Station scoreboards (< 2s update) and idempotent high-concurrency battle submissions (300 simultaneous submitters).
  - `user_badges(user_id, badge_id)` (**UNIQUE**) & `(user_id, awarded_at)`, `quests(course_id, active)`, `quest_progress(user_id, quest_id)` (**UNIQUE**) & `(user_id, completed)`: Fast badge/quest progress and profile rendering.
  - `audit_logs(actor_id, created_at)`, `(entity_type, entity_id, created_at)`, `(action, created_at)`, `notifications(user_id, read_at, created_at)`: Fast admin/faculty audit trails and unread student notifications.

### DEC-006: Config-Driven Ticket Class Curve & Admin-Editable XP Rules

- **Status:** Accepted
- **Summary:**
  - The 6 ticket classes (`General`, `Sleeper`, `3AC`, `2AC`, `1AC`, `Rajdhani`) and their `minKm` thresholds are defined via validated configuration (`config/levels.json` / `LEVEL_CURVE_JSON` env override / `PlatformSetting`), never hardcoded inside `@studyyatra/xp-engine` functions.
  - All 8 default XP rules live in the `xp_rules` Postgres table (`amount`, `formula`, `daily_cap`, `per_source_unique`, `enabled`) and are served through a Redis cache with immediate key invalidation on admin updates so rule changes take effect without redeploying.

### DEC-007: End-to-End Authentication, Stateless Redis Sessions & Default-Deny RBAC

- **Status:** Accepted
- **Summary:**
  - **Auth Methods:** Email + password (`argon2id` hashing, single-use SHA-256 hashed email verification & password-reset tokens in `auth_tokens`) and Google OAuth via Auth.js v5 (`next-auth`) bridging via HMAC-signed (`INTERNAL_AUTH_SECRET`) `/api/auth/bridge` -> Fastify `POST /auth/oauth/google` so all logins share one stateless Redis session store.
  - **Domain & Allowlist Gate:** Self-signup and Google OAuth restrict accounts to `ALLOWED_SIGNUP_DOMAINS` (env) plus the admin-managed `email_allowlist` table.
  - **Stateless Security Controls:** Redis-backed opaque `httpOnly` `sy_session` cookies with session rotation (`POST /auth/rotate`, login, onboarding) and full session revocation on password reset; CSRF protection (`sy_csrf` + `x-csrf-token` on all mutating requests); Redis login rate limiting (`429` + `Retry-After`) and exponential account lockout (`423` + `Retry-After`); `@fastify/helmet` headers and strict `CORS_ORIGIN` allowlist.
  - **Default-Deny RBAC:** Global `onRequest` hook rejects unauthenticated requests (`401`) for all non-public routes; `requireRole` enforces `STUDENT`/`FACULTY`/`ADMIN`; `FacultySection` restricts `FACULTY` to assigned sections only (`403` otherwise).

### DEC-008: Quiz System, BullMQ AI Generation & Spaced Repetition

- **Status:** Accepted
- **Summary:**
  - **Faculty Question Banks:** CSV and JSON uploads validate every row atomically with Zod and return row-level error reports (`rowNumber`, `field`, `message`). Sample banks of 56 Python Fundamentals and 54 Data Structures approved questions live in `/data/sample-quiz-banks/`.
  - **AI Syllabus Worker:** BullMQ (`studyyatra-question-generation`) dispatches jobs to a pluggable `LlmProvider` (`OpenAiCompatibleLlmProvider` or `OllamaLlmProvider`). Generated drafts carry `ai_original_json` so faculty review (`APPROVE`, `EDIT_AND_APPROVE`, `REJECT`) accurately tracks the acceptance-without-edits rate. Only `APPROVED` questions are ever served.
  - **Daily Quiz & Concurrency:** `POST /quiz/daily/start` selects 3–5 `APPROVED` syllabus-week questions using a supportive adaptive accuracy mix and persists `question_ids_json` on `QuizAttempt` (`UNIQUE (user_id, quiz_date)`). Questions are served one at a time with `correctOptionIndex` and `explanation*` stripped until answered. Final completion uses an atomic `updateMany(..., completedAt: null)` guard + `XpLedgerService` ledger idempotency so concurrent final submissions award `15 + 5 * correctCount` at most once per day.
  - **Learning First Review:** Wrong answers and manual bookmarks feed `RevisionItem` with Leitner spaced-repetition intervals (`1d -> 3d -> 7d -> 14d -> 30d`) and English/Hindi/Hinglish explanations.

### DEC-009: Timezone-Aware Streaks, Chai Break Freezes, Event-Driven Badges & Multi-Channel Notifications

- **Status:** Accepted
- **Summary:**
  - **Streaks & Midnight Boundaries:** Qualifying actions (`DAILY_QUIZ`, `SUBMIT_ASSIGNMENT`, `CODING_PROBLEM`, `ATTEND_CLASS`) evaluate local calendar dates via `Intl.DateTimeFormat` against the user's configured IANA timezone (`Asia/Kolkata` default). Live state caches in Redis (`sy:streak:<userId>`) with PostgreSQL `streaks` and `freeze_tokens` as the authoritative source of truth and a repeatable BullMQ nightly reconciliation job (`studyyatra-engagement`, `35 18 * * *` UTC / `00:05` IST).
  - **Chai Break Freezes & Streak Bonus:** Students receive 2 monthly freeze passes tracked by `freeze_tokens(user_id, month_key, used_at)` (`@@index([user_id, month_key, used_at])`). Missed days auto-consume an available Chai Break pass (recording exact `used_for_date` so covered gaps are never double-consumed or double-counted) and dispatch a themed notification. The `+50 XP` 7-day bonus routes strictly through `@studyyatra/xp-engine` + `XpLedgerService` using idempotent `sourceId = "<userId>:cycle-<streakCycleNumber>"` so it awards at most once per streak cycle.
  - **Event-Driven Badges & Topic Quests:** `XpLedgerService` triggers an asynchronous post-award lifecycle hook driving `BadgeEngine` across Milestone (`RULE_COUNT`, `STREAK_DAYS`, `TOTAL_KM`, `FREEZE_USED`), Topic Quest (`Quest` + `QuestProgress` + optional `QUEST_REWARD`), and personal-baseline Improvement (`TEST_IMPROVEMENT_PCT` comparing a student's own latest two `TestResult` records). Concurrency safety relies on `user_badges(user_id, badge_id)` unique constraint `P2002` capture so badges and notifications fire strictly once.
  - **Supportive Multi-Channel Notifications:** `NotificationService` dispatches in-app rows (`notifications`), SMTP email (`Mailer.sendNotificationEmail`), and optional Telegram Bot API messages (`TELEGRAM_BOT_TOKEN`). Daily `"your streak is about to end"` nudges (`STREAK_NUDGE`) use Redis atomic `SET NX EX` + DB index `notifications(user_id, type, local_date_key)` to enforce a hard 1-per-local-day cap with zero shaming copy.

### DEC-010: Railway Zone Leagues, Redis Sorted-Set Leaderboards, Anonymous Privacy & Socket.IO Hub

- **Status:** Accepted
- **Summary:**
  - **Weekly Railway Zones (~20 Students):** `LeagueService` (`Tier 1 Local Passenger Zone` through `Tier 6 Rajdhani Flagship Zone`) partitions eligible students into ~20-student brackets grouped by similar lifetime XP level and same campus tier when population allows (`>= 15`), merging smaller campus counts across the same tier so no bracket is isolated. Late starters & newcomers land in an open Tier 1 bracket on their first action or view.
  - **Idempotent & Resumable Rollover:** The repeatable BullMQ job `WEEKLY_LEAGUE_ROLLOVER` (`30 18 * * 0` UTC = Monday `00:00` IST) claims completed brackets atomically (`WHERE id = ? AND processed_at IS NULL`), promotes Top 5 (`rank 1..5`, capped at Tier 6), relegates Bottom 3 (never below Tier 1, skipped if bracket size < 9), and creates missing next-week brackets cleanly (`skipDuplicates` + existing-membership filter) so crashes or re-runs never duplicate rows or double-promote.
  - **Redis Sorted-Set Leaderboards & Fair Boards:** `LeaderboardService` maintains weekly and monthly IST-window sorted sets (`league`, `batch`, `campus`, `all_campus`, `most_improved`) with cold-cache PostgreSQL rebuilds, plus an inclusive `personal_best` board that remains active even for `opt_out_leaderboard = true` users. Bottom ranks never display red shaming labels — instead showing `CLIMBING_TRACK` with positive weekly `progressDeltaKm`.
  - **Anonymous Privacy Boundary:** `sanitizeUserIdentity` enforces strict masking (`displayAlias`, `"generic-ticket"` avatar, salted `anon-...` `subjectKey`, zero emails) across all public API boards, Socket.IO broadcasts, CSV exports, and PDF exports (`buildLeaderboardPdfBuffer`), with controlled exceptions strictly for self-view (`viewerUserId === user.id` on JSON responses) and audit-logged `FACULTY`/`ADMIN` exports (`/faculty/audit/leaderboards/export`).
  - **Real-Time Socket.IO + Polling Fallback:** `RealtimeHub` (`socket.io` + `@socket.io/redis-adapter`) enforces cookie session auth on handshake, batches dirty room broadcasts every `500 ms`, proxies cleanly through Nginx `/socket.io/`, and pairs with a client-side 10s polling fallback in `LeaderboardView`.

### DEC-011: Station vs Station & Junction vs Junction Team Battles (Redis Stream Burst + Normalized Scoring)

- **Status:** Accepted
- **Summary:**
  - **Burst Absorption & Instant Reply:** `POST /battles/:id/submit` validates window boundaries (`startsAt <= now < endsAt`), team membership (`SECTION_VS_SECTION` vs `CAMPUS_VS_CAMPUS`), problem set membership, and server-side XP computation (`@studyyatra/xp-engine`), then acquires an atomic Redis idempotency key (`SET NX`), appends to Redis Stream `sy:stream:battles:v1` (`XADD`), updates live Redis team counters (`HINCRBY` + `SADD` rider set), triggers throttled Socket.IO room broadcast (`scheduleBattleBroadcast`, `<= 250 ms`), and replies immediately with `202 Accepted`.
  - **Batched Idempotent Persistence:** `BattleBatchIngestionWorker` drains 50-item chunks into PostgreSQL `battle_submissions` and `xp_events` (`createMany(..., skipDuplicates: true)`) inside a transaction and recalculates authoritative `battle_teams` metrics (`total_xp`, `submission_count`, `participant_count`) before acknowledging stream entries (`XDEL`). Slow database writes never block live HTTP submission bursts or cause double counting.
  - **Participation Normalization:** Teams rank by `perParticipantAvg = totalXp / Math.max(1, participantCount)` with `totalXp` tie-breaker so smaller sections beat larger sections on higher average engagement. Both `perParticipantAvg` and `totalXp` appear together with an explicit explanation banner and Framer Motion [`TrainRaceTrack`](../apps/web/src/components/TrainRaceTrack.tsx).
  - **Exact Deadline Closing & Final Rewards:** `endsAt` checks lock late submissions (`409`), trigger atomic `finalizeBattle` (`WHERE finalized_at IS NULL`), flush remaining queued items, compute top MVPs (strictly respecting `isAnonymous`), and award participant bonus XP (`BATTLE_BONUS`: `+25` winning team / `+15` challengers via `XpLedgerService`).

### DEC-012: Six-Layer Anti-Gaming Engine, Coding Bio Verification & Faculty Override

- **Status:** Accepted
- **Summary:**
  - **Quiz Spam & Response Guard:** `POST /quiz/daily/start` and `/quiz/daily/:attemptId/answer` enforce Redis rate limits across all 3 dimensions (`userId`, `ip`, `deviceFingerprint`) alongside `< 2000ms` `FAST_RESPONSE` telemetry, 1/day `QuizAttempt` constraint, and post-completion locks (`409`).
  - **Code/Text Similarity & Answer-Sharing Clusters:** `AntiGamingService` strips comments/whitespace and applies alpha-normalized 3-gram token Jaccard similarity (`>= 0.80` threshold) on `CodeAnswerSubmission`, plus temporal sliding-window scanning (`<= 60s`) across wrong MCQ answers to flag collusion clusters into `integrity_flags` and `audit_logs`.
  - **Bio-Verified Coding Practice:** `CodingVerificationService` binds unique `(platform, handle)` ownership via one-time tokens (`sy-verify-...`) checked against live LeetCode/Codeforces/GitHub profile APIs, rejects unsolved problems with `FAKE_CODING_CLAIM`, enforces the 10/day XP cap and per-problem uniqueness, and falls back gracefully to `verified: false` faculty manual verification if an external API is unreachable.
  - **XP Spike Audit & Neutral Void Override:** `detectXpSpikes` computes both personal 14-day baseline z-scores and cohort z-scores into `IntegrityFlag`. `XpLedgerService.voidXpEvent` preserves the `VOIDED` ledger row, recalculates active totals, writes `AuditLog`, and dispatches a calm neutral `XP_ADJUSTMENT_NOTICE` without affecting grades.
  - **Automated Cheat Simulation Report:** `pnpm cheat-simulations` ([`scripts/cheat-simulations/index.ts`](../scripts/cheat-simulations/index.ts)) executes 6 live cheating scenarios and generates [`/docs/test-report/anti-gaming.md`](./test-report/anti-gaming.md).

### DEC-013: Materialized-View Dashboards, Section-Scoped Faculty Desk & Admin Control Tower

- **Status:** Accepted
- **Summary:**
  - **PostgreSQL Materialized Views + Redis Versioned Cache:** Migration [`20261214180000_dashboard_materialized_views`](../apps/api/prisma/migrations/20261214180000_dashboard_materialized_views/migration.sql) creates `mv_section_daily_activity`, `mv_section_topic_accuracy`, and `mv_student_xp_summary` with `UNIQUE` indexes so `REFRESH MATERIALIZED VIEW CONCURRENTLY` runs without blocking writes (scheduled every 10 minutes via `engagementWorker` and manually triggerable via `POST /admin/dashboards/refresh`). [`DashboardAggregationService`](../apps/api/src/services/dashboardAggregationService.ts) pairs those views with Redis versioned caching (`sy:dash:version`, 60s TTL, invalidated immediately on XP awards, XP voids, flag resolutions, and user updates) and falls back with 1:1 mathematical parity to direct Prisma aggregations when materialized views are unavailable.
  - **Faculty Stationmaster Desk (`Own Sections Only`):** [`/faculty/dashboard`](../apps/web/src/app/faculty/dashboard/page.tsx) and `/faculty/*` routes restrict `FACULTY` strictly to `assignedSectionIds` via `assertFacultySectionAccess` across metrics, silent 5+ day riders, private `FACULTY_GENTLE_NUDGE` alerts (capped at 1/day, zero public shaming), pending draft questions, section-scoped flags, section-scoped XP voids (`POST /faculty/xp-events/:id/void`), and RFC-4180 CSV exports (`/faculty/dashboard/export`) that mask `isAnonymous: true` students to `displayAlias` + redacted addresses.
  - **Admin Control Tower (`ADMIN` Only):** [`AdminControlService`](../apps/api/src/services/adminControlService.ts) and [`/admin/dashboard`](../apps/web/src/app/admin/dashboard/page.tsx) provide formula-validated live XP rule editing with pre-save 7-day historical + `@studyyatra/xp-engine` scenario effect previews, badge/quest activation toggles, Railway Zone rollover & battle close controls, user role/FacultySection management, searchable AuditLog + XP spike queues, and Postgres/Redis system health probes.
  - **StudyYatra Railway Visuals:** Custom [`RailwayActivityTrack`](../apps/web/src/components/RailwayCharts.tsx) and [`RailwayStruggleMap`](../apps/web/src/components/RailwayCharts.tsx) components map course syllabi and quiz accuracy stations (`<55%` Hibiscus Struggling, `55–74%` Saffron Caution, `75–84%` Mango Steady, `>=85%` Teal Smooth) using exclusively StudyYatra tokens.
