# StudyYatra

Gamified learning platform for MSOT students built on an Indian Railway learning journey metaphor.

## Workspace Layout

- `apps/web` — Next.js 14 App Router (TypeScript strict, Tailwind CSS, Framer Motion, PWA manifest + service worker)
- `apps/api` — Fastify API (TypeScript strict, Zod validation, pino logging, Prisma + Postgres, Redis)
- `packages/shared` — Shared TypeScript types and Zod schemas
- `packages/xp-engine` — Pure TypeScript XP engine (zero I/O)
- `infra` — Docker Compose (`postgres`, `redis`, `api`, `web`, `nginx` reverse proxy)
- `docs` — Project brief, design system, decisions log, and handoff tracker

## Prerequisites

- Node.js `>= 20` and `pnpm >= 9`
- PostgreSQL 16 + Redis 7 (or Docker Compose)

## Quick Start

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. One-command Docker stack (Postgres, Redis, API, Web, Nginx):
   ```bash
   docker compose up --build
   ```
3. Or local setup & dev (with Postgres and Redis running):
   ```bash
   pnpm setup
   pnpm dev
   ```

## Scripts

- `pnpm setup` — install dependencies, generate Prisma client, run migrations, and seed database
- `pnpm dev` — start API and Web in development mode
- `pnpm test` — run unit tests across all workspaces
- `pnpm lint` — run ESLint and Prettier checks
- `pnpm typecheck` — run strict TypeScript checks across all workspaces
- `pnpm build` — build shared packages, API, and Web production artifacts
