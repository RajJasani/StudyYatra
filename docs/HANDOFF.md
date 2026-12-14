# StudyYatra — Handoff

## Completed

- Created [`/docs/PROJECT_BRIEF.md`](./PROJECT_BRIEF.md), [`/docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md), [`/docs/DECISIONS.md`](./DECISIONS.md), and [`/docs/HANDOFF.md`](./HANDOFF.md).
- Scaffolded the `pnpm` monorepo, 29+ model Prisma schema + migrations, pure `@studyyatra/xp-engine`, config-driven level curve, Redis-cached `XpRulesService`, append-only `XpLedgerService`, and 200-student seed script.
- Implemented end-to-end Auth (`argon2id`, Auth.js Google OAuth bridge, verification & password reset, Redis sessions + rotation, rate limits, exponential lockout, CSRF, default-deny RBAC, faculty section scoping, `/login`, `/signup`, `/forgot-password`, `/onboarding`).
- **Quiz System (`DEC-008`):**
  - Updated Prisma schema + migration [`20261214132000_quiz_system`](../apps/api/prisma/migrations/20261214132000_quiz_system/migration.sql) adding multilingual explanations (`explanation_hi`, `explanation_hinglish`), AI approval audit fields (`ai_original_json`, `accepted_without_edits`, `rejection_reason`, `reviewed_at`), `question_ids_json` on `QuizAttempt`, and `RevisionItem` spaced-repetition table.
  - Implemented CSV & JSON question bank upload with validated template (`CSV_TEMPLATE_STRING`) and atomic row-level error reporting (`QuestionBankService`).
  - Implemented BullMQ AI question generation worker (`apps/api/src/workers/questionGenWorker.ts`) with pluggable `LlmProvider` (`OpenAiCompatibleLlmProvider` & `OllamaLlmProvider`), faculty approval queue (`APPROVE` / `EDIT_AND_APPROVE` / `REJECT`), and acceptance-without-edits rate calculation.
  - Implemented adaptive non-punishing Daily Quiz (`DailyQuizService`: 3–5 `APPROVED` questions from taught week topics, once/day DB + service enforcement, one question at a time with zero answer/explanation leakage, atomic concurrency guard + XP engine award `15 + 5 * correct`, copy-paste & response-time anti-gaming telemetry).
  - Implemented Wrong-Answer Review & 'Revise Later' Leitner spaced-repetition queue (`1d -> 3d -> 7d -> 14d -> 30d`).
  - Created two 50+ question sample banks in [`/data/sample-quiz-banks/`](../data/sample-quiz-banks/python-fundamentals.json) (56 Python Fundamentals + 54 Data Structures questions with English/Hindi/Hinglish explanations) and wired them into `seed.ts`.
  - Built StudyYatra-themed `/quiz`, `/quiz/review`, and `/faculty/questions` pages with English / Hindi / Hinglish toggle.
  - Added integration tests in [`apps/api/src/services/quiz.test.ts`](../apps/api/src/services/quiz.test.ts).
- **Streaks, Chai Break Freezes, Badges, Quests & Notifications (`DEC-009`):**
  - Updated Prisma schema + migration [`20261214134500_streaks_badges_notifications`](../apps/api/prisma/migrations/20261214134500_streaks_badges_notifications/migration.sql) adding user `timezone`, `reminder_hour`, `telegram_chat_id`, `Streak.streak_cycle_number`, `FreezeToken.month_key`, `Badge.icon_key`, `Quest.rule_key` + `badge_id`, and `Notification.channel` + `local_date_key`.
  - Implemented [`StreakService`](../apps/api/src/services/streakService.ts) with timezone-aware midnight rollover (`Asia/Kolkata` default), Redis streak caching + Postgres source of truth, automatic 2/month Chai Break freeze consumption (`used_for_date`), streak pause/reset without negative XP, once-per-streak 7-day `STREAK_BONUS` (+50 XP via XP engine), and BullMQ repeatable nightly reconciliation + hourly reminder workers ([`engagementWorker.ts`](../apps/api/src/workers/engagementWorker.ts)).
  - Implemented event-driven [`BadgeEngine`](../apps/api/src/services/badgeEngine.ts) triggered on awarded `XpEvent`s for Milestone, Topic Quest (`QuestProgress` + `QUEST_REWARD`), and personal-baseline `+15%` Improvement badges, with `P2002` concurrency protection and no-code Faculty/Admin creation endpoints (`POST /faculty/badges`, `POST /faculty/quests`).
  - Implemented [`NotificationService`](../apps/api/src/services/notificationService.ts) & [`TelegramBotAdapter`](../apps/api/src/services/notificationService.ts) + `Mailer.sendNotificationEmail` supporting in-app alerts, configurable reminder hour, and 1/day-capped non-shaming streak nudges.
  - Built 24 custom StudyYatra SVG sticker badges with Framer Motion unlock reveal (`prefers-reduced-motion` aware) in [`BadgeStickers.tsx`](../apps/web/src/components/BadgeStickers.tsx), student pages `/badges` and `/notifications`, faculty `/faculty/quests` builder, updated `seed.ts`, and added unit/integration tests in [`streakAndBadges.test.ts`](../apps/api/src/services/streakAndBadges.test.ts) and [`BadgeStickers.test.tsx`](../apps/web/src/components/BadgeStickers.test.tsx).
- **Weekly Railway Zone Leagues, Redis Leaderboards, Anonymous Privacy & Real-Time Socket.IO (`DEC-010`):**
  - Updated Prisma schema + migration [`20261214154500_leagues_leaderboards`](../apps/api/prisma/migrations/20261214154500_leagues_leaderboards/migration.sql) adding `League.campus_group`, `League.processed_at` (`@@index([week_end, processed_at])`), and `LeagueMembership.starting_total_xp`.
  - Implemented [`LeagueService`](../apps/api/src/services/leagueService.ts) grouping ~20 students per zone tier (preferring same campus tier when `>= 15`), placing newcomers/late starters into starter Zone 1, and running an idempotent & resumable Monday 00:00 IST rollover job (`WEEKLY_LEAGUE_ROLLOVER` in [`engagementWorker.ts`](../apps/api/src/workers/engagementWorker.ts)) promoting Top 5 and relegating Bottom 3 (never below Tier 1).
  - Implemented [`LeaderboardService`](../apps/api/src/services/leaderboardService.ts) using Redis sorted sets for weekly & monthly `league`, `batch`, `campus`, `all_campus`, and `most_improved` boards, plus `personal_best` (preserved even when opted out of public boards), non-shaming `CLIMBING_TRACK` framing, RFC-4180 CSV & pure-TS PDF exports, and strict `sanitizeUserIdentity` enforcement (allowing only self-view on JSON and audit-logged `FACULTY`/`ADMIN` exports).
  - Implemented [`RealtimeHub`](../apps/api/src/services/realtimeHub.ts) (`socket.io` + `@socket.io/redis-adapter`) with session authentication, 500 ms coalesced room broadcast throttling, Nginx `/socket.io/` upgrade proxy in [`nginx.conf`](../infra/nginx/nginx.conf), and graceful client polling fallback on [`/leaderboards`](../apps/web/src/app/leaderboards/page.tsx) ([`LeaderboardView.tsx`](../apps/web/src/components/LeaderboardView.tsx)).
  - Added tests in [`leaguesAndLeaderboards.test.ts`](../apps/api/src/services/leaguesAndLeaderboards.test.ts) and [`LeaderboardView.test.tsx`](../apps/web/src/components/LeaderboardView.test.tsx) proving 3-week rollover correctness, idempotent re-run, 0 anonymous identity leaks across endpoints/exports/Socket.IO, and 1-week promotion & badge fairness for bottom-quartile students.

## Decisions

- **GitHub repository:** All project changes are committed and pushed to `https://github.com/RajJasani/StudyYatra` (`origin/main`).
- **Quiz, AI Queue & Anti-Leak (`DEC-008`):** Documented CSV/JSON validation, BullMQ + pluggable LLM provider, atomic final-answer concurrency lock, and Leitner spaced repetition in [`/docs/DECISIONS.md`](./DECISIONS.md).
- **Streaks, Badges & Notifications (`DEC-009`):** Documented timezone rollover, `FreezeToken.used_for_date` reconciliation, `P2002` concurrency badge safety, and 1/day nudge capping in [`/docs/DECISIONS.md`](./DECISIONS.md).
- **Railway Zones & Real-Time Leaderboards (`DEC-010`):** Documented 20-student zone partitioning, `processed_at` resumable Monday rollover, Redis sorted-set windows, strict anonymous sanitizer & PDF/CSV exports, and 500 ms throttled Socket.IO adapter in [`/docs/DECISIONS.md`](./DECISIONS.md).

## Open issues

- Local machine does not have Docker Desktop, PostgreSQL, or Redis installed, so live multi-replica `@socket.io/redis-adapter` pub/sub and `prisma migrate deploy` / `prisma db seed` against Postgres remain unverified locally (verified offline via `prisma validate`, `prisma migrate diff`, in-memory sorted-set/Prisma/Socket.IO harnesses, Next.js production build, and Playwright E2E).
- Remaining core features from `PROJECT_BRIEF.md` not yet built: student Rail Pass profile & XP history page (`/profile`), Station vs Station live team battles (300 simultaneous submitters, <2s updates), Anti-gaming copy-paste/XP-spike audit tooling, Faculty engagement/struggling-topics/5+-day silent student dashboard, and load/pilot/testing report deliverables.

## Next step

1. Implement Student Rail Pass XP history profile (`/profile`) and Station vs Station live Team Battles (Section vs Section & Campus vs Campus, Redis + Socket.IO <2s scoreboard under 300+ simultaneous submitters).
2. Implement Faculty Dashboard (class engagement, struggling topics, 5+-day silent students) and Anti-gaming XP-spike audit & faculty override voiding views.
