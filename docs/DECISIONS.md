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
