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
import { registerAdminDashboardRoutes } from "./routes/adminDashboard.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerBattleRoutes } from "./routes/battles.js";
import { registerEngagementRoutes } from "./routes/engagement.js";
import { registerFacultyDashboardRoutes } from "./routes/facultyDashboard.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerIntegrityRoutes } from "./routes/integrity.js";
import { registerLeaderboardRoutes } from "./routes/leaderboards.js";
import { registerProtectedRoutes } from "./routes/protected.js";
import { registerQuizRoutes } from "./routes/quiz.js";
import { AdminControlService } from "./services/adminControlService.js";
import { AntiGamingService } from "./services/antiGamingService.js";
import { AuthService } from "./services/authService.js";
import { BadgeEngine } from "./services/badgeEngine.js";
import {
  BattleBatchIngestionWorker,
  MemoryBattleStreamBackend,
  RedisBattleStreamBackend,
} from "./services/battleIngestionQueue.js";
import { BattleService } from "./services/battleService.js";
import {
  CodingVerificationService,
  HttpCodingPlatformClient,
  type CodingPlatformClient,
} from "./services/codingVerificationService.js";
import { DailyQuizService } from "./services/dailyQuizService.js";
import { DashboardAggregationService } from "./services/dashboardAggregationService.js";
import {
  LeaderboardService,
  RedisSortedSetStore,
  type LeaderboardRedisStore,
  type SortedSetEntry,
} from "./services/leaderboardService.js";
import { LeagueService } from "./services/leagueService.js";
import { LoggingMailer, type Mailer } from "./services/mailer.js";
import {
  NotificationService,
  RedisNotificationThrottleStore,
  TelegramBotAdapter,
  type NotificationThrottleStore,
} from "./services/notificationService.js";
import { QuestionBankService } from "./services/questionBankService.js";
import type { RateLimitStore } from "./services/rateLimiter.js";
import { RealtimeHub } from "./services/realtimeHub.js";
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
  codingPlatformClient?: CodingPlatformClient;
  mailer?: Mailer;
  enableLogger?: boolean;
}

export interface AppServices {
  streakService: StreakService;
  badgeEngine: BadgeEngine;
  notificationService: NotificationService;
  leagueService: LeagueService;
  leaderboardService: LeaderboardService;
  realtimeHub: RealtimeHub;
  battleService: BattleService;
  battleBatchWorker: BattleBatchIngestionWorker;
  antiGaming: AntiGamingService;
  codingVerification: CodingVerificationService;
  xpLedger: XpLedgerService;
  dashboardAggregation: DashboardAggregationService;
  adminControl: AdminControlService;
}

class MemorySortedSetFallback implements LeaderboardRedisStore {
  private readonly sets = new Map<string, Map<string, number>>();

  public async zadd(key: string, entries: readonly SortedSetEntry[]): Promise<void> {
    const bucket = this.sets.get(key) ?? new Map<string, number>();
    for (const e of entries) {
      bucket.set(e.member, e.score);
    }
    this.sets.set(key, bucket);
  }

  public async zincrby(key: string, increment: number, member: string): Promise<void> {
    const bucket = this.sets.get(key) ?? new Map<string, number>();
    bucket.set(member, (bucket.get(member) ?? 0) + increment);
    this.sets.set(key, bucket);
  }

  public async zrem(key: string, member: string): Promise<void> {
    this.sets.get(key)?.delete(member);
  }

  public async zrevrangeWithScores(
    key: string,
    start: number,
    stop: number,
  ): Promise<SortedSetEntry[]> {
    const bucket = this.sets.get(key);
    if (!bucket) return [];
    const sorted = Array.from(bucket.entries())
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => b.score - a.score || a.member.localeCompare(b.member));
    const endIdx = stop < 0 ? sorted.length : stop + 1;
    return sorted.slice(start, endIdx);
  }

  public async zcard(key: string): Promise<number> {
    return this.sets.get(key)?.size ?? 0;
  }

  public async expire(): Promise<void> {
    return;
  }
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
    codingPlatformClient,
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
  const leagueService = new LeagueService(
    prisma,
    notificationService,
    enableLogger ? app.log : undefined,
  );
  const sortedSetStore: LeaderboardRedisStore = redisClient
    ? new RedisSortedSetStore(redisClient)
    : new MemorySortedSetFallback();
  const leaderboardService = new LeaderboardService(
    prisma,
    sortedSetStore,
    leagueService,
    enableLogger ? app.log : undefined,
  );
  const realtimeHub = new RealtimeHub(app, {
    allowedOrigins,
    sessions,
    authService,
    leaderboardService,
    ...(redisClient ? { redisClient } : {}),
    ...(enableLogger ? { logger: app.log } : {}),
  });
  const battleBackend = redisClient
    ? new RedisBattleStreamBackend(redisClient)
    : new MemoryBattleStreamBackend();
  const battleBatchWorker = new BattleBatchIngestionWorker(
    prisma,
    battleBackend,
    (battleIds) => {
      for (const bId of battleIds) {
        realtimeHub.scheduleBattleBroadcast(bId);
      }
    },
    enableLogger ? app.log : undefined,
  );
  const battleService = new BattleService(
    prisma,
    rulesService,
    xpLedger,
    battleBatchWorker,
    notificationService,
    (battleId) => realtimeHub.scheduleBattleBroadcast(battleId),
    (battleId, scoreboard) => realtimeHub.emitBattleClosed(battleId, scoreboard),
    enableLogger ? app.log : undefined,
  );
  realtimeHub.setBattleScoreboardProvider((battleId) =>
    battleService.getBattleScoreboard(battleId, null),
  );
  battleBatchWorker.start(150);

  const antiGaming = new AntiGamingService(prisma, rateLimiter, enableLogger ? app.log : undefined);
  const codingVerification = new CodingVerificationService(
    prisma,
    codingPlatformClient ?? new HttpCodingPlatformClient(),
    xpLedger,
    antiGaming,
    enableLogger ? app.log : undefined,
  );
  const dashboardAggregation = new DashboardAggregationService(
    prisma,
    resolvedCache,
    notificationService,
    enableLogger ? app.log : undefined,
    env.DEFAULT_TIMEZONE,
  );
  const adminControl = new AdminControlService(
    prisma,
    rulesService,
    probes,
    dashboardAggregation,
    enableLogger ? app.log : undefined,
  );

  xpLedger.setOnXpAwarded(async (xpEvent) => {
    await streakService.recordQualifyingAction({
      userId: xpEvent.userId,
      ruleKey: xpEvent.ruleKey,
      occurredAt: xpEvent.occurredAt,
    });
    await badgeEngine.evaluateForXpEvent(xpEvent);
    const { dirtyRooms } = await leaderboardService.onXpAwarded({
      userId: xpEvent.userId,
      amount: xpEvent.amount,
      occurredAt: xpEvent.occurredAt,
    });
    realtimeHub.scheduleLeaderboardBroadcast(dirtyRooms);
    await dashboardAggregation.invalidateCache();
  });

  xpLedger.setOnXpVoided(async (voided) => {
    await notificationService.dispatchNotification({
      userId: voided.userId,
      type: "XP_ADJUSTMENT_NOTICE",
      title: "Route Adjustment Recorded",
      body: `A faculty review adjusted entry (${voided.ruleKey}, ${voided.amount} km). Note: ${voided.voidReason}. Your other verified kilometres and official academic grades remain unchanged.`,
    });
    await dashboardAggregation.invalidateCache();
  });

  const questionBank = new QuestionBankService(prisma);
  const dailyQuiz = new DailyQuizService(prisma, xpLedger, env.CURRENT_SYLLABUS_WEEK);

  app.decorate("engagementServices", {
    streakService,
    badgeEngine,
    notificationService,
    leagueService,
    leaderboardService,
    realtimeHub,
    battleService,
    battleBatchWorker,
    antiGaming,
    codingVerification,
    xpLedger,
    dashboardAggregation,
    adminControl,
  } satisfies AppServices);

  app.addHook("onClose", async () => {
    await battleBatchWorker.stop();
    await realtimeHub.close();
  });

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
    antiGaming,
    ...(questionGenEnqueuer ? { questionGenEnqueuer } : {}),
  });
  await registerEngagementRoutes(app, {
    prisma,
    streakService,
    badgeEngine,
    notificationService,
  });
  await registerLeaderboardRoutes(app, {
    prisma,
    leagueService,
    leaderboardService,
  });
  await registerBattleRoutes(app, {
    prisma,
    battleService,
    rulesService,
  });
  await registerIntegrityRoutes(app, {
    prisma,
    xpLedger,
    antiGaming,
    codingVerification,
    dashboardAggregation,
  });
  await registerFacultyDashboardRoutes(app, {
    dashboardAggregation,
  });
  await registerAdminDashboardRoutes(app, {
    adminControl,
    dashboardAggregation,
  });

  return app;
}
