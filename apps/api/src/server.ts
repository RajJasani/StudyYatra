import { PrismaClient } from "@prisma/client";
import { Redis } from "ioredis";
import { buildApp, type AppServices } from "./app.js";
import { loadEnvOrExit } from "./config/env.js";
import { createReadinessProbes } from "./lib/probes.js";
import { createLlmProvider } from "./services/llmProvider.js";
import { createMailer } from "./services/mailer.js";
import { RedisRateLimitStore } from "./services/rateLimiter.js";
import { RedisSessionStore } from "./services/sessionStore.js";
import { startEngagementWorkerAndSchedules } from "./workers/engagementWorker.js";
import { BullMqQuestionEnqueuer, startQuestionGenWorker } from "./workers/questionGenWorker.js";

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
  const questionGenEnqueuer = new BullMqQuestionEnqueuer(env.REDIS_URL);

  const worker =
    env.LLM_PROVIDER === "ollama" || (env.LLM_API_KEY && env.LLM_API_KEY.trim().length > 0)
      ? startQuestionGenWorker(prisma, env.REDIS_URL, createLlmProvider(env))
      : null;

  const app = await buildApp({
    env,
    probes,
    prisma,
    sessions,
    rateLimiter,
    redisCache: redis,
    redisClient: redis,
    questionGenEnqueuer,
    mailer,
  });

  const engagementServices = (app as unknown as { engagementServices: AppServices })
    .engagementServices;
  const engagementWorker = await startEngagementWorkerAndSchedules(
    env.REDIS_URL,
    engagementServices.streakService,
    app.log,
    engagementServices.leagueService,
    engagementServices.battleService,
    engagementServices.dashboardAggregation,
  );

  redis.on("error", (error: unknown) => {
    app.log.error({ err: error }, "Redis client error");
  });

  if (worker) {
    worker.on("failed", (job, error) => {
      app.log.error({ jobId: job?.id, err: error }, "Question generation worker job failed");
    });
  }

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info({ signal }, "Shutting down API gracefully");

    try {
      await app.close();
      await engagementWorker.close();
      if (worker) {
        await worker.close();
      }
      await questionGenEnqueuer.close();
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
