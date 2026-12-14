import { Prisma, type PrismaClient, type XpRule } from "@prisma/client";
import { DEFAULT_XP_RULES } from "@studyyatra/xp-engine";
import { describe, expect, it, vi } from "vitest";
import { buildApp, type AppServices } from "../app.js";
import { loadLevelCurve } from "../config/levels.js";
import type { ReadinessProbes } from "../lib/probes.js";
import {
  CapturingMailer,
  InMemoryRateLimitStore,
  InMemorySessionStore,
  TEST_ENV,
} from "../test/inMemoryAuthHarness.js";
import { BadgeEngine } from "./badgeEngine.js";
import {
  NotificationService,
  type NotificationThrottleStore,
  type TelegramNotifier,
} from "./notificationService.js";
import {
  addDaysToDateKey,
  dateOnlyToKey,
  StreakService,
  toLocalDateKey,
  type CachedStreakState,
  type StreakCacheStore,
} from "./streakService.js";
import { XpLedgerService } from "./xpLedgerService.js";
import { XpRulesService, type RedisCacheClient } from "./xpRulesService.js";

class InMemoryRedisCache implements RedisCacheClient {
  public readonly store = new Map<string, string>();
  public async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }
  public async set(key: string, value: string): Promise<string> {
    this.store.set(key, value);
    return "OK";
  }
  public async del(key: string): Promise<number> {
    return this.store.delete(key) ? 1 : 0;
  }
}

class InMemoryStreakCache implements StreakCacheStore {
  public readonly map = new Map<string, CachedStreakState>();
  public async get(userId: string): Promise<CachedStreakState | null> {
    return this.map.get(userId) ?? null;
  }
  public async set(userId: string, state: CachedStreakState): Promise<void> {
    this.map.set(userId, state);
  }
  public async del(userId: string): Promise<void> {
    this.map.delete(userId);
  }
}

class InMemoryThrottleStore implements NotificationThrottleStore {
  public readonly keys = new Set<string>();
  public async acquireDailySlot(key: string): Promise<boolean> {
    if (this.keys.has(key)) {
      return false;
    }
    this.keys.add(key);
    return true;
  }
}

class CapturingTelegram implements TelegramNotifier {
  public readonly messages: { chatId: string; text: string }[] = [];
  public async sendMessage(
    chatId: string,
    text: string,
  ): Promise<{ sent: boolean; reason?: string }> {
    this.messages.push({ chatId, text });
    return { sent: true };
  }
}

function makeUniqueError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "6.19.3",
  });
}

function createEngagementPrismaDouble() {
  const users = new Map<
    string,
    {
      id: string;
      email: string;
      name: string;
      displayAlias: string;
      role: "STUDENT" | "FACULTY" | "ADMIN";
      timezone: string;
      reminderHour: number;
      telegramChatId: string | null;
      lastActiveAt: Date | null;
      passwordHash: string | null;
      emailVerifiedAt: Date | null;
      onboardingCompleted: boolean;
      failedLoginAttempts: number;
      lockedUntil: Date | null;
      campusId: string | null;
      sectionId: string | null;
      isAnonymous: boolean;
      optOutLeaderboard: boolean;
      googleSub: string | null;
      createdAt: Date;
      updatedAt: Date;
      facultySections: { sectionId: string }[];
    }
  >();

  const courses = new Map<string, { id: string; code: string; title: string }>();
  const topics = new Map<
    string,
    { id: string; courseId: string; weekNumber: number; stationCode: string; title: string }
  >();
  const rules = new Map<string, XpRule>();

  for (const r of DEFAULT_XP_RULES) {
    rules.set(r.key, {
      key: r.key,
      label: r.label,
      amount: r.amount,
      formula: r.formula,
      dailyCap: r.dailyCap,
      perSourceUnique: r.perSourceUnique,
      enabled: r.enabled,
      updatedById: "admin-1",
      updatedAt: new Date(),
    });
  }
  rules.set("QUEST_REWARD", {
    key: "QUEST_REWARD",
    label: "Topic Quest Completion Reward",
    amount: 50,
    formula: "QUEST_CONFIGURED",
    dailyCap: null,
    perSourceUnique: true,
    enabled: true,
    updatedById: "admin-1",
    updatedAt: new Date(),
  });

  const xpEvents: {
    id: string;
    userId: string;
    ruleKey: string;
    sourceType: string;
    sourceId: string;
    amount: number;
    status: "ACTIVE" | "VOIDED";
    createdAt: Date;
    metadata?: unknown;
  }[] = [];

  const streaks = new Map<
    string,
    {
      id: string;
      userId: string;
      currentStreak: number;
      longestStreak: number;
      lastQualifiedDate: Date | null;
      bonusAwardedAtStreak: number;
      streakCycleNumber: number;
      updatedAt: Date;
    }
  >();

  const freezeTokens: {
    id: string;
    userId: string;
    monthKey: string;
    grantedReason: string;
    usedForDate: Date | null;
    usedAt: Date | null;
    createdAt: Date;
  }[] = [];

  const badges: {
    id: string;
    code: string;
    name: string;
    description: string;
    category: "MILESTONE" | "STREAK" | "TOPIC_QUEST" | "IMPROVEMENT";
    iconKey: string;
    criteriaJson: unknown;
    createdAt: Date;
  }[] = [];

  const userBadges: {
    id: string;
    userId: string;
    badgeId: string;
    awardedAt: Date;
    metadata: unknown;
  }[] = [];

  const quests: {
    id: string;
    code: string;
    courseId: string;
    topicId: string | null;
    ruleKey: string;
    badgeId: string | null;
    title: string;
    description: string;
    targetCount: number;
    rewardXp: number;
    active: boolean;
    createdAt: Date;
  }[] = [];

  const questProgresses: {
    id: string;
    userId: string;
    questId: string;
    currentCount: number;
    completed: boolean;
    completedAt: Date | null;
    updatedAt: Date;
  }[] = [];

  const testResults: {
    id: string;
    userId: string;
    courseId: string;
    testCode: string;
    title: string;
    scorePercent: number;
    testDate: Date;
    createdAt: Date;
  }[] = [];

  const notifications: {
    id: string;
    userId: string;
    type: string;
    channel: string;
    localDateKey: string | null;
    title: string;
    body: string;
    readAt: Date | null;
    createdAt: Date;
  }[] = [];

  const auditLogs: {
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string;
  }[] = [];

  const matchesDateFilter = (val: Date | null, filter: unknown): boolean => {
    if (!filter || typeof filter !== "object") return true;
    const f = filter as Record<string, unknown>;
    if ("not" in f && f["not"] === null) return val !== null;
    if ("in" in f && Array.isArray(f["in"])) {
      if (!val) return false;
      const key = val.toISOString().slice(0, 10);
      return f["in"].some((d) => d instanceof Date && d.toISOString().slice(0, 10) === key);
    }
    return true;
  };

  const client: Record<string, unknown> = {
    xpRule: {
      findMany: async () => Array.from(rules.values()),
    },
    course: {
      findUnique: async ({ where }: { where: { id: string } }) => courses.get(where.id) ?? null,
      findMany: async () => Array.from(courses.values()),
    },
    topic: {
      findUnique: async ({ where }: { where: { id: string } }) => topics.get(where.id) ?? null,
    },
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return users.get(where.id) ?? null;
        if (where.email) {
          for (const u of users.values()) {
            if (u.email === where.email) return u;
          }
        }
        return null;
      },
      findMany: async ({ where }: { where?: { role?: string } } = {}) =>
        Array.from(users.values()).filter((u) => !where?.role || u.role === where.role),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = users.get(where.id);
        if (!existing) throw new Error("User not found");
        const updated = { ...existing, ...data, updatedAt: new Date() };
        users.set(where.id, updated);
        return updated;
      },
    },
    xpEvent: {
      findUnique: async ({
        where,
      }: {
        where: {
          userId_ruleKey_sourceType_sourceId: {
            userId: string;
            ruleKey: string;
            sourceType: string;
            sourceId: string;
          };
        };
      }) => {
        const k = where.userId_ruleKey_sourceType_sourceId;
        return (
          xpEvents.find(
            (e) =>
              e.userId === k.userId &&
              e.ruleKey === k.ruleKey &&
              e.sourceType === k.sourceType &&
              e.sourceId === k.sourceId,
          ) ?? null
        );
      },
      count: async ({
        where,
      }: {
        where: {
          userId: string;
          ruleKey: string;
          status: "ACTIVE" | "VOIDED";
          createdAt?: { gte: Date; lt: Date };
        };
      }) =>
        xpEvents.filter(
          (e) =>
            e.userId === where.userId &&
            e.ruleKey === where.ruleKey &&
            e.status === where.status &&
            (!where.createdAt ||
              (e.createdAt >= where.createdAt.gte && e.createdAt < where.createdAt.lt)),
        ).length,
      aggregate: async ({ where }: { where: { userId: string; status: "ACTIVE" | "VOIDED" } }) => {
        const total = xpEvents
          .filter((e) => e.userId === where.userId && e.status === where.status)
          .reduce((acc, e) => acc + e.amount, 0);
        return { _sum: { amount: total } };
      },
      groupBy: async ({ where }: { where: { userId: string; status: "ACTIVE" | "VOIDED" } }) => {
        const counts = new Map<string, number>();
        for (const e of xpEvents) {
          if (e.userId === where.userId && e.status === where.status) {
            counts.set(e.ruleKey, (counts.get(e.ruleKey) ?? 0) + 1);
          }
        }
        return Array.from(counts.entries()).map(([ruleKey, c]) => ({
          ruleKey,
          _count: { _all: c },
        }));
      },
      create: async ({ data }: { data: (typeof xpEvents)[number] }) => {
        const dup = xpEvents.some(
          (e) =>
            e.userId === data.userId &&
            e.ruleKey === data.ruleKey &&
            e.sourceType === data.sourceType &&
            e.sourceId === data.sourceId,
        );
        if (dup) throw makeUniqueError();
        const created = {
          ...data,
          id: `xp-${xpEvents.length + 1}`,
          createdAt: data.createdAt ?? new Date(),
        };
        xpEvents.push(created);
        return created;
      },
    },
    streak: {
      findUnique: async ({ where }: { where: { userId: string } }) =>
        streaks.get(where.userId) ?? null,
      findMany: async ({
        where,
      }: {
        where?: { currentStreak?: { gt?: number } };
      } = {}) =>
        Array.from(streaks.values())
          .filter((s) =>
            where?.currentStreak?.gt !== undefined
              ? s.currentStreak > where.currentStreak.gt
              : true,
          )
          .map((s) => ({
            ...s,
            user: users.get(s.userId) ?? { id: s.userId, timezone: "Asia/Kolkata" },
          })),
      create: async ({
        data,
      }: {
        data: {
          userId: string;
          currentStreak: number;
          longestStreak: number;
          bonusAwardedAtStreak: number;
          streakCycleNumber: number;
        };
      }) => {
        const row = {
          id: `st-${streaks.size + 1}`,
          userId: data.userId,
          currentStreak: data.currentStreak,
          longestStreak: data.longestStreak,
          lastQualifiedDate: null,
          bonusAwardedAtStreak: data.bonusAwardedAtStreak,
          streakCycleNumber: data.streakCycleNumber,
          updatedAt: new Date(),
        };
        streaks.set(data.userId, row);
        return row;
      },
      update: async ({
        where,
        data,
      }: {
        where: { userId: string };
        data: Partial<typeof streaks extends Map<string, infer V> ? V : never>;
      }) => {
        const existing = streaks.get(where.userId);
        if (!existing) throw new Error("Streak not found");
        const updated = { ...existing, ...data, updatedAt: new Date() };
        streaks.set(where.userId, updated);
        return updated;
      },
    },
    freezeToken: {
      count: async ({
        where,
      }: {
        where: { userId: string; monthKey?: string; usedAt?: unknown };
      }) =>
        freezeTokens.filter((t) => {
          if (t.userId !== where.userId) return false;
          if (where.monthKey !== undefined && t.monthKey !== where.monthKey) return false;
          if (where.usedAt === null && t.usedAt !== null) return false;
          if (
            where.usedAt &&
            typeof where.usedAt === "object" &&
            "not" in (where.usedAt as Record<string, unknown>) &&
            t.usedAt === null
          ) {
            return false;
          }
          return true;
        }).length,
      createMany: async ({
        data,
      }: {
        data: { userId: string; monthKey: string; grantedReason: string }[];
      }) => {
        for (const item of data) {
          freezeTokens.push({
            id: `fz-${freezeTokens.length + 1}`,
            userId: item.userId,
            monthKey: item.monthKey,
            grantedReason: item.grantedReason,
            usedForDate: null,
            usedAt: null,
            createdAt: new Date(),
          });
        }
        return { count: data.length };
      },
      findMany: async ({
        where,
      }: {
        where: {
          userId: string;
          monthKey?: string | { in: string[] };
          usedAt?: null;
          usedForDate?: unknown;
        };
      }) =>
        freezeTokens.filter((t) => {
          if (t.userId !== where.userId) return false;
          if (typeof where.monthKey === "string" && t.monthKey !== where.monthKey) return false;
          if (
            where.monthKey &&
            typeof where.monthKey === "object" &&
            !where.monthKey.in.includes(t.monthKey)
          ) {
            return false;
          }
          if (where.usedAt === null && t.usedAt !== null) return false;
          if (where.usedForDate && !matchesDateFilter(t.usedForDate, where.usedForDate)) {
            return false;
          }
          return true;
        }),
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; usedAt: null };
        data: { usedForDate: Date; usedAt: Date };
      }) => {
        const tok = freezeTokens.find((t) => t.id === where.id && t.usedAt === null);
        if (!tok) return { count: 0 };
        tok.usedForDate = data.usedForDate;
        tok.usedAt = data.usedAt;
        return { count: 1 };
      },
    },
    badge: {
      findMany: async () => [...badges],
      findUnique: async ({ where }: { where: { id?: string; code?: string } }) =>
        badges.find((b) => (where.id ? b.id === where.id : b.code === where.code)) ?? null,
      create: async ({ data }: { data: (typeof badges)[number] }) => {
        const created = {
          ...data,
          id: `bg-${badges.length + 1}`,
          createdAt: new Date(),
        };
        badges.push(created);
        return created;
      },
    },
    userBadge: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        userBadges.filter((ub) => ub.userId === where.userId),
      create: async ({
        data,
      }: {
        data: { userId: string; badgeId: string; awardedAt: Date; metadata: unknown };
      }) => {
        const exists = userBadges.some(
          (ub) => ub.userId === data.userId && ub.badgeId === data.badgeId,
        );
        if (exists) {
          throw makeUniqueError();
        }
        const created = { id: `ub-${userBadges.length + 1}`, ...data };
        userBadges.push(created);
        return created;
      },
    },
    quest: {
      findMany: async ({
        where,
      }: {
        where?: { active?: boolean; ruleKey?: string; OR?: { topicId: string | null }[] };
      } = {}) =>
        quests
          .filter((q) => {
            if (where?.active !== undefined && q.active !== where.active) return false;
            if (where?.ruleKey && q.ruleKey !== where.ruleKey) return false;
            if (where?.OR) {
              return where.OR.some((cond) => q.topicId === cond.topicId);
            }
            return true;
          })
          .map((q) => ({
            ...q,
            course: courses.get(q.courseId) ?? { id: q.courseId, code: "C1", title: "Course" },
            topic: q.topicId ? (topics.get(q.topicId) ?? null) : null,
            badge: q.badgeId ? (badges.find((b) => b.id === q.badgeId) ?? null) : null,
          })),
      findUnique: async ({ where }: { where: { code?: string; id?: string } }) =>
        quests.find((q) => (where.code ? q.code === where.code : q.id === where.id)) ?? null,
      create: async ({ data }: { data: (typeof quests)[number] }) => {
        const created = {
          ...data,
          topicId: data.topicId ?? null,
          badgeId: data.badgeId ?? null,
          id: `q-${quests.length + 1}`,
          createdAt: new Date(),
        };
        quests.push(created);
        return {
          ...created,
          course: courses.get(created.courseId),
          topic: created.topicId ? (topics.get(created.topicId) ?? null) : null,
          badge: created.badgeId ? (badges.find((b) => b.id === created.badgeId) ?? null) : null,
        };
      },
    },
    questProgress: {
      findMany: async ({ where }: { where: { userId: string; completed?: boolean } }) =>
        questProgresses
          .filter(
            (qp) =>
              qp.userId === where.userId &&
              (where.completed === undefined || qp.completed === where.completed),
          )
          .map((qp) => ({
            ...qp,
            quest: quests.find((q) => q.id === qp.questId) ?? { code: "UNKNOWN" },
          })),
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId_questId: { userId: string; questId: string } };
        create: { userId: string; questId: string; currentCount: number; completed: boolean };
        update: { currentCount: { increment: number } };
      }) => {
        const existing = questProgresses.find(
          (qp) =>
            qp.userId === where.userId_questId.userId &&
            qp.questId === where.userId_questId.questId,
        );
        if (existing) {
          existing.currentCount += update.currentCount.increment;
          existing.updatedAt = new Date();
          return existing;
        }
        const created = {
          id: `qp-${questProgresses.length + 1}`,
          userId: create.userId,
          questId: create.questId,
          currentCount: create.currentCount,
          completed: create.completed,
          completedAt: null,
          updatedAt: new Date(),
        };
        questProgresses.push(created);
        return created;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; completed: boolean };
        data: { completed: boolean; completedAt: Date };
      }) => {
        const qp = questProgresses.find(
          (p) => p.id === where.id && p.completed === where.completed,
        );
        if (!qp) return { count: 0 };
        qp.completed = data.completed;
        qp.completedAt = data.completedAt;
        return { count: 1 };
      },
    },
    testResult: {
      findMany: async ({ where, take }: { where: { userId: string }; take?: number }) =>
        testResults
          .filter((tr) => tr.userId === where.userId)
          .sort(
            (a, b) =>
              b.testDate.getTime() - a.testDate.getTime() ||
              b.createdAt.getTime() - a.createdAt.getTime(),
          )
          .slice(0, take ?? 50),
    },
    notification: {
      findFirst: async ({
        where,
      }: {
        where: { userId: string; type: string; localDateKey: string };
      }) =>
        notifications.find(
          (n) =>
            n.userId === where.userId &&
            n.type === where.type &&
            n.localDateKey === where.localDateKey,
        ) ?? null,
      findUnique: async ({ where }: { where: { id: string } }) =>
        notifications.find((n) => n.id === where.id) ?? null,
      findMany: async ({ where, take }: { where: { userId: string }; take?: number }) =>
        notifications
          .filter((n) => n.userId === where.userId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, take ?? 50),
      count: async ({ where }: { where: { userId: string; readAt: null } }) =>
        notifications.filter((n) => n.userId === where.userId && n.readAt === null).length,
      create: async ({
        data,
      }: {
        data: {
          userId: string;
          type: string;
          channel: string;
          localDateKey?: string;
          title: string;
          body: string;
        };
      }) => {
        const created = {
          id: `nt-${notifications.length + 1}`,
          userId: data.userId,
          type: data.type,
          channel: data.channel,
          localDateKey: data.localDateKey ?? null,
          title: data.title,
          body: data.body,
          readAt: null,
          createdAt: new Date(),
        };
        notifications.push(created);
        return created;
      },
      update: async ({ where, data }: { where: { id: string }; data: { readAt: Date } }) => {
        const row = notifications.find((n) => n.id === where.id);
        if (!row) throw new Error("Notification not found");
        row.readAt = data.readAt;
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { userId: string; readAt: null };
        data: { readAt: Date };
      }) => {
        let count = 0;
        for (const n of notifications) {
          if (n.userId === where.userId && n.readAt === null) {
            n.readAt = data.readAt;
            count += 1;
          }
        }
        return { count };
      },
    },
    auditLog: {
      create: async ({
        data,
      }: {
        data: { actorId: string | null; action: string; entityType: string; entityId: string };
      }) => {
        auditLogs.push(data);
        return data;
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn(client),
  };

  return {
    prisma: client as unknown as PrismaClient,
    users,
    courses,
    topics,
    xpEvents,
    streaks,
    freezeTokens,
    badges,
    userBadges,
    quests,
    questProgresses,
    testResults,
    notifications,
    auditLogs,
  };
}

function buildStack() {
  const db = createEngagementPrismaDouble();
  const mailer = new CapturingMailer();
  const telegram = new CapturingTelegram();
  const throttle = new InMemoryThrottleStore();
  const streakCache = new InMemoryStreakCache();
  const redisCache = new InMemoryRedisCache();

  const rulesService = new XpRulesService(db.prisma, redisCache);
  const xpLedger = new XpLedgerService(db.prisma, rulesService, loadLevelCurve());
  const notificationService = new NotificationService(db.prisma, mailer, telegram, throttle);
  const streakService = new StreakService(
    db.prisma,
    xpLedger,
    notificationService,
    streakCache,
    "Asia/Kolkata",
  );
  const badgeEngine = new BadgeEngine(db.prisma, notificationService, xpLedger);

  xpLedger.setOnXpAwarded(async (event) => {
    await streakService.recordQualifyingAction({
      userId: event.userId,
      ruleKey: event.ruleKey,
      occurredAt: event.occurredAt,
    });
    await badgeEngine.evaluateForXpEvent(event);
  });

  db.users.set("stu-1", {
    id: "stu-1",
    email: "aarav@msot.studyyatra.in",
    name: "Aarav Sharma",
    displayAlias: "Deccan Express",
    role: "STUDENT",
    timezone: "Asia/Kolkata",
    reminderHour: 20,
    telegramChatId: "tg-aarav",
    lastActiveAt: null,
    passwordHash: null,
    emailVerifiedAt: new Date(),
    onboardingCompleted: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    campusId: "campus-1",
    sectionId: "sec-1",
    isAnonymous: false,
    optOutLeaderboard: false,
    googleSub: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    facultySections: [],
  });

  return {
    db,
    mailer,
    telegram,
    streakCache,
    xpLedger,
    notificationService,
    streakService,
    badgeEngine,
  };
}

describe("Streaks, Chai Breaks, Badges, Quests & Notification Service", () => {
  it("handles IST midnight boundaries without double-counting same local day", async () => {
    const { streakService } = buildStack();

    // 2026-12-10 18:20 UTC = 2026-12-10 23:50 Asia/Kolkata
    const d1 = await streakService.recordQualifyingAction({
      userId: "stu-1",
      ruleKey: "DAILY_QUIZ",
      occurredAt: new Date("2026-12-10T18:20:00.000Z"),
    });
    expect(d1.currentStreak).toBe(1);

    // 2026-12-10 18:35 UTC = 2026-12-11 00:05 Asia/Kolkata (same UTC date, NEXT IST day!)
    const d2 = await streakService.recordQualifyingAction({
      userId: "stu-1",
      ruleKey: "CODING_PROBLEM",
      occurredAt: new Date("2026-12-10T18:35:00.000Z"),
    });
    expect(d2.currentStreak).toBe(2);

    // Another action later on 2026-12-11 IST must NOT bump streak to 3
    const d2SameDay = await streakService.recordQualifyingAction({
      userId: "stu-1",
      ruleKey: "ATTEND_CLASS",
      occurredAt: new Date("2026-12-11T12:00:00.000Z"),
    });
    expect(d2SameDay.currentStreak).toBe(2);
    expect(toLocalDateKey(new Date("2026-12-10T18:35:00.000Z"), "Asia/Kolkata")).toBe("2026-12-11");
  });

  it("auto-consumes monthly Chai Break freezes up to 2/month with notification and resets streak once exhausted", async () => {
    const { db, mailer, telegram, streakService } = buildStack();

    // Active Dec 01, Dec 02, Dec 03
    for (let day = 1; day <= 3; day += 1) {
      await streakService.recordQualifyingAction({
        userId: "stu-1",
        ruleKey: "DAILY_QUIZ",
        occurredAt: new Date(`2026-12-0${day}T09:00:00.000Z`),
      });
    }
    expect(db.streaks.get("stu-1")?.currentStreak).toBe(3);

    // Miss Dec 04; log in on Dec 05 -> auto-consumes Chai Break #1 for 2026-12-04
    const afterFreeze1 = await streakService.recordQualifyingAction({
      userId: "stu-1",
      ruleKey: "CODING_PROBLEM",
      occurredAt: new Date("2026-12-05T09:00:00.000Z"),
    });
    expect(afterFreeze1.freezeConsumed).toBe(true);
    expect(afterFreeze1.frozenDates).toEqual(["2026-12-04"]);
    expect(afterFreeze1.currentStreak).toBe(4);
    expect(mailer.notifications.some((n) => n.subject.includes("Chai Break"))).toBe(true);
    expect(telegram.messages.some((m) => m.text.includes("Chai Break"))).toBe(true);

    // Nightly reconciliation on Dec 07 checks missed Dec 06 -> consumes Chai Break #2
    const reconcile1 = await streakService.reconcileStreaks(new Date("2026-12-07T02:00:00.000Z"));
    expect(reconcile1.freezesConsumedCount).toBe(1);
    expect(db.streaks.get("stu-1")?.currentStreak).toBe(4);

    // Miss Dec 07 too -> nightly reconciliation on Dec 08 sees 0 freezes left -> resets cleanly without negative XP
    const reconcile2 = await streakService.reconcileStreaks(new Date("2026-12-08T02:00:00.000Z"));
    expect(reconcile2.streaksResetCount).toBe(1);
    expect(db.streaks.get("stu-1")?.currentStreak).toBe(0);
    expect(db.streaks.get("stu-1")?.streakCycleNumber).toBe(2);
    expect(db.xpEvents.some((e) => e.amount < 0)).toBe(false);
  });

  it("awards 7-day 50 XP streak bonus strictly once per streak cycle, and again only after a reset cycle", async () => {
    const { db, xpLedger, streakService } = buildStack();

    // 7 consecutive days (Dec 01 .. Dec 07)
    for (let day = 1; day <= 7; day += 1) {
      const dd = String(day).padStart(2, "0");
      await xpLedger.awardXpForEvent({
        userId: "stu-1",
        ruleKey: "DAILY_QUIZ",
        sourceType: "QUIZ",
        sourceId: `q-${dd}`,
        verifiedSource: true,
        payload: { correctCount: 3, totalQuestions: 3 },
        occurredAt: new Date(`2026-12-${dd}T09:00:00.000Z`),
      });
    }

    const cycle1Bonuses = db.xpEvents.filter((e) => e.ruleKey === "STREAK_BONUS");
    expect(cycle1Bonuses).toHaveLength(1);
    expect(cycle1Bonuses[0]?.amount).toBe(50);

    // Days 8..14 in the SAME streak must NOT award a second 7-day bonus
    for (let day = 8; day <= 14; day += 1) {
      const dd = String(day).padStart(2, "0");
      await xpLedger.awardXpForEvent({
        userId: "stu-1",
        ruleKey: "DAILY_QUIZ",
        sourceType: "QUIZ",
        sourceId: `q-${dd}`,
        verifiedSource: true,
        payload: { correctCount: 3, totalQuestions: 3 },
        occurredAt: new Date(`2026-12-${dd}T09:00:00.000Z`),
      });
    }
    expect(db.xpEvents.filter((e) => e.ruleKey === "STREAK_BONUS")).toHaveLength(1);

    // Force exhaustion & streak reset (miss Dec 15..Dec 18), then start new 7-day streak Dec 19..Dec 25
    await streakService.reconcileStreaks(new Date("2026-12-19T02:00:00.000Z"));
    expect(db.streaks.get("stu-1")?.currentStreak).toBe(0);

    for (let day = 19; day <= 25; day += 1) {
      const dd = String(day).padStart(2, "0");
      await xpLedger.awardXpForEvent({
        userId: "stu-1",
        ruleKey: "DAILY_QUIZ",
        sourceType: "QUIZ",
        sourceId: `q-${dd}`,
        verifiedSource: true,
        payload: { correctCount: 3, totalQuestions: 3 },
        occurredAt: new Date(`2026-12-${dd}T09:00:00.000Z`),
      });
    }

    expect(db.xpEvents.filter((e) => e.ruleKey === "STREAK_BONUS")).toHaveLength(2);
  });

  it("evaluates milestone, topic quest, and +15% improvement badges, and awards badges strictly once under concurrency", async () => {
    const { db, xpLedger, badgeEngine } = buildStack();

    db.courses.set("ds-201", { id: "ds-201", code: "DS201", title: "Data Structures" });
    db.topics.set("topic-rec", {
      id: "topic-rec",
      courseId: "ds-201",
      weekNumber: 4,
      stationCode: "DS-W04",
      title: "Recursion & Backtracking",
    });

    const firstQuizBadge = await badgeEngine.createBadge("admin-1", {
      code: "FIRST_QUIZ",
      name: "Signal Starter",
      description: "Completed your first quiz",
      category: "MILESTONE",
      iconKey: "first_quiz",
      criteria: { type: "RULE_COUNT", ruleKey: "DAILY_QUIZ", minCount: 1 },
    });

    const recursionBadge = await badgeEngine.createBadge("admin-1", {
      code: "RECURSION_STAMP",
      name: "Recursion Loop Stamp",
      description: "Solved Recursion problems",
      category: "TOPIC_QUEST",
      iconKey: "recursion_quest",
      criteria: { type: "QUEST_COMPLETION", questCode: "FINISH_RECURSION" },
    });

    await badgeEngine.createBadge("admin-1", {
      code: "FAST_CLIMB_15",
      name: "Fast Climb Express",
      description: "Improved +15% on your own last test",
      category: "IMPROVEMENT",
      iconKey: "comeback_15",
      criteria: { type: "TEST_IMPROVEMENT_PCT", minDeltaPct: 15 },
    });

    await badgeEngine.createQuest("admin-1", {
      code: "FINISH_RECURSION",
      courseId: "ds-201",
      topicId: "topic-rec",
      ruleKey: "CODING_PROBLEM",
      badgeId: recursionBadge.id,
      title: "Finish all Recursion problems",
      description: "Complete 2 recursion problems",
      targetCount: 2,
      rewardXp: 50,
      active: true,
    });

    // Simulate concurrent evaluation on an already-eligible student -> ONLY ONE UserBadge created!
    await xpLedger.awardXpForEvent({
      userId: "stu-1",
      ruleKey: "DAILY_QUIZ",
      sourceType: "QUIZ",
      sourceId: "2026-12-10",
      verifiedSource: true,
      payload: { correctCount: 4, totalQuestions: 5 },
    });

    // Verify P2002 race immunity directly via 10 simultaneous grantBadgeOnce calls on a fresh badge
    const raceBadge = await badgeEngine.createBadge("admin-1", {
      code: "RACE_SAFE",
      name: "Signal Lock",
      description: "Concurrency safe stamp",
      category: "MILESTONE",
      iconKey: "punch",
      criteria: { type: "TOTAL_KM", minKm: 10 },
    });

    const grantOutcomes = await Promise.all(
      Array.from({ length: 10 }, () =>
        badgeEngine.grantBadgeOnce({
          userId: "stu-1",
          badge: raceBadge,
          metadata: { source: "concurrency-test" },
        }),
      ),
    );
    expect(grantOutcomes.filter(Boolean)).toHaveLength(1);
    expect(db.userBadges.filter((ub) => ub.badgeId === raceBadge.id)).toHaveLength(1);
    expect(db.userBadges.some((ub) => ub.badgeId === firstQuizBadge.id)).toBe(true);

    // Solve 2 recursion coding problems -> completes quest & unlocks RECURSION_STAMP + 50 XP reward
    await xpLedger.awardXpForEvent({
      userId: "stu-1",
      ruleKey: "CODING_PROBLEM",
      sourceType: "CODING",
      sourceId: "prob-1",
      verifiedSource: true,
      payload: { difficulty: "MEDIUM", topicId: "topic-rec" },
    });
    await xpLedger.awardXpForEvent({
      userId: "stu-1",
      ruleKey: "CODING_PROBLEM",
      sourceType: "CODING",
      sourceId: "prob-2",
      verifiedSource: true,
      payload: { difficulty: "MEDIUM", topicId: "topic-rec" },
    });
    expect(db.userBadges.some((ub) => ub.badgeId === recursionBadge.id)).toBe(true);
    expect(db.xpEvents.some((e) => e.ruleKey === "QUEST_REWARD" && e.amount === 50)).toBe(true);

    // Student improves +18% over OWN prior test -> unlocks FAST_CLIMB_15
    db.testResults.push(
      {
        id: "t-1",
        userId: "stu-1",
        courseId: "ds-201",
        testCode: "T1",
        title: "Test 1",
        scorePercent: 52,
        testDate: new Date("2026-12-01T00:00:00Z"),
        createdAt: new Date("2026-12-01T10:00:00Z"),
      },
      {
        id: "t-2",
        userId: "stu-1",
        courseId: "ds-201",
        testCode: "T2",
        title: "Test 2",
        scorePercent: 70,
        testDate: new Date("2026-12-12T00:00:00Z"),
        createdAt: new Date("2026-12-12T10:00:00Z"),
      },
    );
    const unlockedAfterTest = await badgeEngine.evaluateBadgesForUser("stu-1");
    expect(unlockedAfterTest.some((b) => b.code === "FAST_CLIMB_15")).toBe(true);
  });

  it("caps streak-ending nudge notifications at 1 per day with zero shaming language", async () => {
    const { notificationService } = buildStack();

    const first = await notificationService.sendStreakEndingNudge({
      userId: "stu-1",
      localDateKey: "2026-12-14",
      currentStreak: 6,
      freezesRemaining: 2,
    });
    const duplicateSameDay = await notificationService.sendStreakEndingNudge({
      userId: "stu-1",
      localDateKey: "2026-12-14",
      currentStreak: 6,
      freezesRemaining: 2,
    });
    const nextDay = await notificationService.sendStreakEndingNudge({
      userId: "stu-1",
      localDateKey: addDaysToDateKey("2026-12-14", 1),
      currentStreak: 7,
      freezesRemaining: 2,
    });

    expect(first.sent).toBe(true);
    expect(first.notification?.body.toLowerCase()).not.toContain("fail");
    expect(duplicateSameDay).toEqual({ sent: false, reason: "DAILY_NUDGE_CAP_REACHED" });
    expect(nextDay.sent).toBe(true);
  });

  it("enforces RBAC on /faculty/badges and serves /streaks/me, /badges/me & /notifications", async () => {
    const { db } = buildStack();
    const sessions = new InMemorySessionStore();
    const rateLimiter = new InMemoryRateLimitStore();
    const mailer = new CapturingMailer();

    const student = db.users.get("stu-1");
    if (!student) throw new Error("Missing stu-1");
    student.passwordHash = "hashed-in-test";

    db.users.set("fac-1", {
      ...student,
      id: "fac-1",
      email: "prof@msot.studyyatra.in",
      name: "Prof. Kulkarni",
      displayAlias: "Stationmaster",
      role: "FACULTY",
    });

    const probes: ReadinessProbes = {
      checkDatabase: async () => true,
      checkRedis: async () => true,
    };

    const app = await buildApp({
      env: TEST_ENV,
      probes,
      prisma: db.prisma,
      sessions,
      rateLimiter,
      redisCache: new InMemoryRedisCache(),
      mailer,
      enableLogger: false,
    });

    const studentSession = await sessions.createSession("stu-1", "STUDENT");
    const facultySession = await sessions.createSession("fac-1", "FACULTY");

    // Student cannot create custom badges (receives 403 RBAC denial)
    const studentDenied = await app.inject({
      method: "POST",
      url: "/faculty/badges",
      headers: {
        cookie: `sy_session=${studentSession.sessionId}; sy_csrf=${studentSession.data.csrfToken}`,
        "x-csrf-token": studentSession.data.csrfToken,
      },
      payload: {
        code: "HACK_BADGE",
        name: "Unauthorized",
        description: "Should fail with 403",
        category: "MILESTONE",
        iconKey: "first_km",
        criteria: { type: "TOTAL_KM", minKm: 1 },
      },
    });
    expect(studentDenied.statusCode).toBe(403);

    // Faculty can create custom badge without deploy
    const facultyAllowed = await app.inject({
      method: "POST",
      url: "/faculty/badges",
      headers: {
        cookie: `sy_session=${facultySession.sessionId}; sy_csrf=${facultySession.data.csrfToken}`,
        "x-csrf-token": facultySession.data.csrfToken,
      },
      payload: {
        code: "WEEK4_STAR",
        name: "Week 4 Express",
        description: "Solved 5 Week 4 tasks",
        category: "MILESTONE",
        iconKey: "coding_10",
        criteria: { type: "RULE_COUNT", ruleKey: "CODING_PROBLEM", minCount: 5 },
      },
    });
    expect(facultyAllowed.statusCode).toBe(201);

    // Student can query /streaks/me, /badges/me, and update timezone / telegramChatId
    const streakRes = await app.inject({
      method: "GET",
      url: "/streaks/me",
      headers: { cookie: `sy_session=${studentSession.sessionId}` },
    });
    expect(streakRes.statusCode).toBe(200);
    expect(streakRes.json().streak.freezesAvailableThisMonth).toBe(2);

    const prefsRes = await app.inject({
      method: "PUT",
      url: "/notifications/preferences",
      headers: {
        cookie: `sy_session=${studentSession.sessionId}; sy_csrf=${studentSession.data.csrfToken}`,
        "x-csrf-token": studentSession.data.csrfToken,
      },
      payload: {
        timezone: "America/New_York",
        reminderHour: 19,
        telegramChatId: "998877",
      },
    });
    expect(prefsRes.statusCode).toBe(200);
    expect(prefsRes.json().preferences.timezone).toBe("America/New_York");

    const eng = (app as unknown as { engagementServices: AppServices }).engagementServices;
    expect(eng.streakService).toBeDefined();
    expect(dateOnlyToKey(new Date("2026-12-14T00:00:00Z"))).toBe("2026-12-14");
    vi.restoreAllMocks();
    await app.close();
  });
});
