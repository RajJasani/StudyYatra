# StudyYatra — Handoff

## Completed
- Created [`/docs/PROJECT_BRIEF.md`](./PROJECT_BRIEF.md) with the complete StudyYatra brief in structured form (Principles, Must-Have Features, Stretch Goals, XP Economy, Design Rules, Scale Requirements, Testing Evidence, Deliverables, Judging Weights).
- Created [`/docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) defining the StudyYatra train-journey metaphor, light-first palette (`#FFF6E5`, `#FF9F1C`, `#0FA3B1`, `#FFD23F`, `#EF476F`, `#6EC6FF`, `#1D2B53`), typography (`Baloo 2` + `Nunito`), ticket-style perforated cards, hard offset shadows, doodle icons, sticker badges, and forbidden patterns.
- Created [`/docs/DECISIONS.md`](./DECISIONS.md) capturing the foundational product, design, and engineering rules.
- Initialized Git repository on `main` linked to `https://github.com/RajJasani/StudyYatra.git` (`origin`) and synced documentation commits.
- Created [`/docs/HANDOFF.md`](./HANDOFF.md) (this document).

## Decisions
- **GitHub repository:** All project changes are committed and pushed to `https://github.com/RajJasani/StudyYatra` (`origin/main`).
- **Single server-side XP engine:** All XP rules, caps, streak/chai-break calculations, daily limits, and faculty overrides will execute exclusively in a single server-side engine backed by DB-stored admin-configurable rules—never in client code.
- **No placeholder/mock code in production paths:** All production handlers, services, and UI views must use real persisted logic and domain data.
- **Tests alongside code:** Every feature and rule change must ship with automated tests written alongside the implementation, verified by gate commands before handoff.
- **Visual identity locked:** StudyYatra train-journey theme (`Baloo 2` + `Nunito`, warm cream `#FFF6E5` light canvas, ticket cards, hard offset shadows) with strict ban on purple-blue gradients, glassmorphism, generic stock illustrations, and lorem ipsum.

## Open issues
- Tech stack selection (backend framework, database, real-time transport for 300-submitter team battles under 2s scoreboard updates, frontend framework, and load-test tooling) is not yet decided.
- Schema design for the DB-driven XP rules engine, immutable XP ledger, league bucketing (~20 similar-level students), anonymous alias mapping, and audit logs needs to be finalized before implementation.
- Gate commands (lint, typecheck, unit/integration tests, build) will be defined once the repository scaffold is initialized.

## Next step
1. Choose and document the application stack and architecture in [`/docs/DECISIONS.md`](./DECISIONS.md) (targeting 1,000+ students across 4 campuses and 300 simultaneous team-battle submitters with < 2s scoreboard updates).
2. Produce the Game Design Document (max 3 pages) and finalize the database schema + server-side XP engine specification before writing app code.
