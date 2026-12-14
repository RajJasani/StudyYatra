import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import type { PrismaClient } from "@prisma/client";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type { Redis } from "ioredis";
import type { AppEnv } from "./config/env.js";
import { loadLevelCurve } from "./config/levels.js";
import {
  AccountLockedError,
  buildErrorBody,
  mapErrorToResponse,
  RateLimitedError,
} from "./lib/errors.js";
import type { ReadinessProbes } from "./lib/probes.js";
import { registerDefaultDenyAuthGuard } from "./plugins/authGuard.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerEngagementRoutes } from "./routes/engagement.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerProtectedRoutes } from "./routes/protected.js";
import { registerQuizRoutes } from "./routes/quiz.js";
import { AuthService } from "./services/authService.js";
import { BadgeEngine } from "./services/badgeEngine.js";
import { DailyQuizService } from "./services/dailyQuizService.js";
import { LoggingMailer, type Mailer } from "./services/mailer.js";
import {
  NotificationService,
  RedisNotificationThrottleStore,
  TelegramBotAdapter,
  type NotificationThrottleStore,
} from "./services/notificationService.js";
import { QuestionBankService } from "./services/questionBankService.js";
import type { RateLimitStore } from "./services/rateLimiter.js";
import type { SessionStore } from "./services/sessionStore.js";
import {
  RedisStreakCacheStore,
  StreakService,
  type CachedStreakState,
  type StreakCacheStore,
} from "./services/streakService.js";
import { XpLedgerService } from "./services/xpLedgerService.js";
import { XpRulesService, type RedisCacheClient } from "./services/xpRulesService.js";
import type { QuestionGenEnqueuer } from "./workers/questionGenWorker.js";

export interface BuildAppOptions {
  env: AppEnv;
  probes: ReadinessProbes;
  prisma: PrismaClient;
  sessions: SessionStore;
  rateLimiter: RateLimitStore;
  redisCache?: RedisCacheClient;
  redisClient?: Redis;
  questionGenEnqueuer?: QuestionGenEnqueuer;
  mailer?: Mailer;
  enableLogger?: boolean;
}

export interface AppServices {
  streakService: StreakService;
  badgeEngine: BadgeEngine;
  notificationService: NotificationService;
}

class CacheBackedStreakStore implements StreakCacheStore {
  constructor(private readonly cache: RedisCacheClient) {}

  public async get(userId: string): Promise<CachedStreakState | null> {
    const raw = await this.cache.get(`sy:streak:${userId}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as CachedStreakState;
    } catch {
      return null;
    }
  }

  public async set(userId: string, state: CachedStreakState): Promise<void> {
    await this.cache.set(`sy:streak:${userId}`, JSON.stringify(state), "EX", 60 * 60 * 24 * 7);
  }

  public async del(userId: string): Promise<void> {
    await this.cache.del(`sy:streak:${userId}`);
  }
}

class CacheBackedThrottleStore implements NotificationThrottleStore {
  private readonly seen = new Set<string>();

  constructor(private readonly cache: RedisCacheClient) {}

  public async acquireDailySlot(key: string, ttlSeconds: number): Promise<boolean> {
    const existing = await this.cache.get(key);
    if (existing !== null || this.seen.has(key)) {
      return false;
    }
    this.seen.add(key);
    await this.cache.set(key, "1", "EX", ttlSeconds);
    return true;
  }
}

const NOOP_CACHE: RedisCacheClient = {
  get: async () => null,
  set: async () => "OK",
  del: async () => 0,
};

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const {
    env,
    probes,
    prisma,
    sessions,
    rateLimiter,
    redisCache,
    redisClient,
    questionGenEnqueuer,
    mailer,
    enableLogger = true,
  } = options;
  const isProduction = env.NODE_ENV === "production";

  const app = Fastify({
    logger: enableLogger
      ? {
          level: env.LOG_LEVEL,
          redact: ["req.headers.authorization", "req.headers.cookie"],
        }
      : false,
    trustProxy: true,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, {
    crossOriginResourcePolicy: { policy: "same-site" },
  });

  const allowedOrigins = env.CORS_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
    allowedHeaders: ["Content-Type", "x-csrf-token", "Authorization"],
  });

  await app.register(cookie);

  const resolvedCache = redisClient ?? redisCache ?? NOOP_CACHE;
  const resolvedMailer = mailer ?? new LoggingMailer(enableLogger ? app.log : undefined);
  const authService = new AuthService(prisma, sessions, rateLimiter, resolvedMailer, env);
  const levelCurve = loadLevelCurve(env.LEVEL_CURVE_JSON);
  const rulesService = new XpRulesService(prisma, resolvedCache);
  const xpLedger = new XpLedgerService(prisma, rulesService, levelCurve);
  const telegramAdapter = new TelegramBotAdapter(
    env.TELEGRAM_BOT_TOKEN,
    enableLogger ? app.log : undefined,
  );
  const throttleStore: NotificationThrottleStore = redisClient
    ? new RedisNotificationThrottleStore(redisClient)
    : new CacheBackedThrottleStore(resolvedCache);
  const streakCacheStore: StreakCacheStore = redisClient
    ? new RedisStreakCacheStore(redisClient)
    : new CacheBackedStreakStore(resolvedCache);
  const notificationService = new NotificationService(
    prisma,
    resolvedMailer,
    telegramAdapter,
    throttleStore,
    enableLogger ? app.log : undefined,
  );
  const streakService = new StreakService(
    prisma,
    xpLedger,
    notificationService,
    streakCacheStore,
    env.DEFAULT_TIMEZONE,
    enableLogger ? app.log : undefined,
  );
  const badgeEngine = new BadgeEngine(
    prisma,
    notificationService,
    xpLedger,
    enableLogger ? app.log : undefined,
  );

  xpLedger.setOnXpAwarded(async (xpEvent) => {
    await streakService.recordQualifyingAction({
      userId: xpEvent.userId,
      ruleKey: xpEvent.ruleKey,
      occurredAt: xpEvent.occurredAt,
    });
    await badgeEngine.evaluateForXpEvent(xpEvent);
  });

  const questionBank = new QuestionBankService(prisma);
  const dailyQuiz = new DailyQuizService(prisma, xpLedger, env.CURRENT_SYLLABUS_WEEK);

  app.decorate("engagementServices", {
    streakService,
    badgeEngine,
    notificationService,
  } satisfies AppServices);

  registerDefaultDenyAuthGuard(app, { env, sessions, authService });

  app.setNotFoundHandler((request, reply) => {
    return reply
      .status(404)
      .send(
        buildErrorBody("NOT_FOUND", `Route ${request.method} ${request.url} not found`, request.id),
      );
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof RateLimitedError || error instanceof AccountLockedError) {
      void reply.header("Retry-After", String(error.retryAfterSeconds));
    }

    const mapped = mapErrorToResponse(error, request.id, isProduction);
    if (mapped.statusCode >= 500) {
      request.log.error({ err: error, requestId: request.id }, "Unhandled server error");
    } else {
      request.log.warn({ err: error, requestId: request.id }, "Request failed");
    }
    return reply.status(mapped.statusCode).send(mapped.body);
  });

  await registerHealthRoutes(app, probes);
  await registerAuthRoutes(app, { env, authService, sessions });
  await registerProtectedRoutes(app, { env, prisma, authService });
  await registerQuizRoutes(app, {
    prisma,
    questionBank,
    dailyQuiz,
    ...(questionGenEnqueuer ? { questionGenEnqueuer } : {}),
  });
  await registerEngagementRoutes(app, {
    prisma,
    streakService,
    badgeEngine,
    notificationService,
  });

  return app;
}
