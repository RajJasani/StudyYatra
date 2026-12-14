FROM node:22-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable pnpm

FROM base AS builder
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/xp-engine/package.json ./packages/xp-engine/package.json

RUN pnpm install --frozen-lockfile

COPY packages/shared ./packages/shared
COPY packages/xp-engine ./packages/xp-engine
COPY apps/api ./apps/api

RUN pnpm --filter @studyyatra/shared build \
  && pnpm --filter @studyyatra/xp-engine build \
  && pnpm --filter @studyyatra/api db:generate \
  && pnpm --filter @studyyatra/api build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/packages/xp-engine ./packages/xp-engine
COPY --from=builder /app/apps/api ./apps/api
COPY data ./data

EXPOSE 4000

CMD ["sh", "-c", "pnpm --filter @studyyatra/api db:migrate && node apps/api/dist/server.js"]
