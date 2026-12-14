import { PrismaClient } from "@prisma/client";
import { Redis } from "ioredis";
import { buildApp } from "./app.js";
import { loadEnvOrExit } from "./config/env.js";
import { createReadinessProbes } from "./lib/probes.js";
import { createMailer } from "./services/mailer.js";
import { RedisRateLimitStore } from "./services/rateLimiter.js";
import { RedisSessionStore } from "./services/sessionStore.js";

async function start(): Promise<void> {
  const env = loadEnvOrExit();

  const prisma = new PrismaClient();
  const redis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
  });

  const probes = createReadinessProbes(prisma, redis);
  const sessions = new RedisSessionStore(redis);
  const rateLimiter = new RedisRateLimitStore(redis);
  const mailer = createMailer(env);

  const app = await buildApp({
    env,
    probes,
    prisma,
    sessions,
    rateLimiter,
    mailer,
  });

  redis.on("error", (error: unknown) => {
    app.log.error({ err: error }, "Redis client error");
  });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info({ signal }, "Shutting down API gracefully");

    try {
      await app.close();
      await redis.quit().catch(() => {
        redis.disconnect();
      });
      await prisma.$disconnect();
      process.exit(0);
    } catch (error: unknown) {
      app.log.error({ err: error }, "Error during graceful shutdown");
      process.exit(1);
    }
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  await app.listen({
    port: env.API_PORT,
    host: env.API_HOST,
  });
}

void start();
