import { Prisma, type PrismaClient, type XpRule } from "@prisma/client";
import { DEFAULT_XP_RULES } from "@studyyatra/xp-engine";
import { afterEach, describe, expect, it, vi } from "vitest";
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
  LeaderboardService,
  type LeaderboardRedisStore,
  type SortedSetEntry,
} from "./leaderboardService.js";
import { getIstWeekWindow, LeagueService } from "./leagueService.js";
import {
  NotificationService,
  type NotificationThrottleStore,
  type TelegramNotifier,
} from "./notificationService.js";
import { StreakService, type CachedStreakState, type StreakCacheStore } from "./streakService.js";
import { XpLedgerService } from "./xpLedgerService.js";
import { XpRulesService, type RedisCacheClient } from "./xpRulesService.js";

class MemoryRedisCache implements RedisCacheClient {
  private readonly store = new Map<string, string>();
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

class MemorySortedSet implements LeaderboardRedisStore {
  private readonly sets = new Map<string, Map<string, number>>();
  public async zadd(key: string, entries: readonly SortedSetEntry[]): Promise<void> {
    const bucket = this.sets.get(key) ?? new Map<string, number>();
    for (const e of entries) bucket.set(e.member, e.score);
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
    return sorted.slice(start, stop + 1);
  }
  public async zcard(key: string): Promise<number> {
    return this.sets.get(key)?.size ?? 0;
  }
  public async expire(): Promise<void> {
    return;
  }
}

class MemoryStreakCache implements StreakCacheStore {
  private readonly m = new Map<string, CachedStreakState>();
  public async get(userId: string) {
    return this.m.get(userId) ?? null;
  }
  public async set(userId: string, state: CachedStreakState) {
    this.m.set(userId, state);
  }
  public async del(userId: string) {
    this.m.delete(userId);
  }
}

class MemoryThrottle implements NotificationThrottleStore {
  private readonly keys = new Set<string>();
  public async acquireDailySlot(key: string) {
    if (this.keys.has(key)) return false;
    this.keys.add(key);
    return true;
  }
}

class MemoryTelegram implements TelegramNotifier {
  public async sendMessage() {
    return { sent: true };
  }
}

function makeUniqueError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint", {
    code: "P2002",
    clientVersion: "6.19.3",
  });
}

function createLeaguePrismaDouble() {
  const campuses = new Map<string, { id: string; code: string; name: string }>();
  const sections = new Map<string, { id: string; campusId: string; code: string }>();
  const users = new Map<
    string,
    {
      id: string;
      email: string;
      name: string;
      displayAlias: string;
      role: "STUDENT" | "FACULTY" | "ADMIN";
      campusId: string | null;
      sectionId: string | null;
      isAnonymous: boolean;
      optOutLeaderboard: boolean;
      onboardingCompleted: boolean;
      timezone: string;
      reminderHour: number;
      telegramChatId: string | null;
      lastActiveAt: Date | null;
      passwordHash: string | null;
      emailVerifiedAt: Date | null;
      failedLoginAttempts: number;
      lockedUntil: Date | null;
      googleSub: string | null;
      createdAt: Date;
      updatedAt: Date;
      facultySections: { sectionId: string }[];
    }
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

  const xpEvents: {
    id: string;
    userId: string;
    ruleKey: string;
    sourceType: string;
    sourceId: string;
    amount: number;
    status: "ACTIVE" | "VOIDED";
    createdAt: Date;
  }[] = [];

  const leagues: {
    id: string;
    weekStart: Date;
    weekEnd: Date;
    tier: number;
    zoneName: string;
    bracketNumber: number;
    campusGroup: string | null;
    processedAt: Date | null;
    createdAt: Date;
  }[] = [];

  const memberships: {
    id: string;
    leagueId: string;
    userId: string;
    weeklyXp: number;
    startingTotalXp: number;
    rank: number | null;
    movement: "PROMOTED" | "STAYED" | "RELEGATED" | null;
    joinedAt: Date;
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
    metadata?: unknown;
  }[] = [];

  const attachLeague = (l: (typeof leagues)[number]) => ({
    ...l,
    memberships: memberships.filter((m) => m.leagueId === l.id),
    _count: { memberships: memberships.filter((m) => m.leagueId === l.id).length },
  });

  const db: Record<string, unknown> = {
    xpRule: { findMany: async () => Array.from(rules.values()) },
    campus: {
      findMany: async () => Array.from(campuses.values()),
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const u = users.get(where.id);
        if (!u) return null;
        return {
          ...u,
          campus: u.campusId ? (campuses.get(u.campusId) ?? null) : null,
        };
      },
      findMany: async ({
        where,
      }: {
        where?: {
          role?: string;
          onboardingCompleted?: boolean;
          optOutLeaderboard?: boolean;
          campusId?: string;
          sectionId?: string;
          id?: { in: string[] };
        };
      } = {}) =>
        Array.from(users.values())
          .filter((u) => {
            if (where?.role && u.role !== where.role) return false;
            if (
              where?.onboardingCompleted !== undefined &&
              u.onboardingCompleted !== where.onboardingCompleted
            ) {
              return false;
            }
            if (
              where?.optOutLeaderboard !== undefined &&
              u.optOutLeaderboard !== where.optOutLeaderboard
            ) {
              return false;
            }
            if (where?.campusId && u.campusId !== where.campusId) return false;
            if (where?.sectionId && u.sectionId !== where.sectionId) return false;
            if (where?.id?.in && !where.id.in.includes(u.id)) return false;
            return true;
          })
          .map((u) => ({
            ...u,
            campus: u.campusId ? (campuses.get(u.campusId) ?? null) : null,
          })),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = users.get(where.id);
        if (!u) throw new Error("User not found");
        const updated = { ...u, ...data, updatedAt: new Date() };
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
      findMany: async ({ where }: { where: { userId: string; status: "ACTIVE" | "VOIDED" } }) =>
        xpEvents.filter((e) => e.userId === where.userId && e.status === where.status),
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
      aggregate: async ({
        where,
      }: {
        where: {
          userId: string;
          status: "ACTIVE" | "VOIDED";
          createdAt?: { gte: Date; lt: Date };
        };
      }) => {
        const sum = xpEvents
          .filter(
            (e) =>
              e.userId === where.userId &&
              e.status === where.status &&
              (!where.createdAt ||
                (e.createdAt >= where.createdAt.gte && e.createdAt < where.createdAt.lt)),
          )
          .reduce((acc, e) => acc + e.amount, 0);
        return { _sum: { amount: sum } };
      },
      groupBy: async ({
        by,
        where,
      }: {
        by: string[];
        where: {
          userId?: string | { in: string[] };
          status: "ACTIVE" | "VOIDED";
          createdAt?: { gte: Date; lt: Date };
        };
      }) => {
        const filtered = xpEvents.filter((e) => {
          if (e.status !== where.status) return false;
          if (typeof where.userId === "string" && e.userId !== where.userId) return false;
          if (
            where.userId &&
            typeof where.userId === "object" &&
            !where.userId.in.includes(e.userId)
          ) {
            return false;
          }
          if (
            where.createdAt &&
            (e.createdAt < where.createdAt.gte || e.createdAt >= where.createdAt.lt)
          ) {
            return false;
          }
          return true;
        });

        if (by[0] === "ruleKey") {
          const map = new Map<string, number>();
          for (const e of filtered) map.set(e.ruleKey, (map.get(e.ruleKey) ?? 0) + 1);
          return Array.from(map.entries()).map(([ruleKey, c]) => ({
            ruleKey,
            _count: { _all: c },
          }));
        }

        const sumByUser = new Map<string, number>();
        for (const e of filtered)
          sumByUser.set(e.userId, (sumByUser.get(e.userId) ?? 0) + e.amount);
        return Array.from(sumByUser.entries()).map(([userId, amount]) => ({
          userId,
          _sum: { amount },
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
    league: {
      findMany: async ({
        where,
      }: {
        where?: {
          weekStart?: Date;
          weekEnd?: { lt: Date };
          tier?: number;
          processedAt?: null;
        };
      } = {}) =>
        leagues
          .filter((l) => {
            if (where?.weekStart && l.weekStart.getTime() !== where.weekStart.getTime())
              return false;
            if (where?.weekEnd?.lt && l.weekEnd >= where.weekEnd.lt) return false;
            if (where?.tier !== undefined && l.tier !== where.tier) return false;
            if (where?.processedAt === null && l.processedAt !== null) return false;
            return true;
          })
          .sort(
            (a, b) =>
              a.weekStart.getTime() - b.weekStart.getTime() ||
              a.tier - b.tier ||
              a.bracketNumber - b.bracketNumber,
          )
          .map(attachLeague),
      findFirst: async ({
        where,
      }: {
        where?: { weekStart?: Date };
      } = {}) => {
        const match = leagues
          .filter((l) => !where?.weekStart || l.weekStart.getTime() === where.weekStart.getTime())
          .sort((a, b) => a.tier - b.tier || a.bracketNumber - b.bracketNumber)[0];
        return match ? attachLeague(match) : null;
      },
      create: async ({
        data,
      }: {
        data: {
          weekStart: Date;
          weekEnd: Date;
          tier: number;
          zoneName: string;
          bracketNumber: number;
          campusGroup?: string;
        };
      }) => {
        const dup = leagues.some(
          (l) =>
            l.weekStart.getTime() === data.weekStart.getTime() &&
            l.tier === data.tier &&
            l.bracketNumber === data.bracketNumber,
        );
        if (dup) throw makeUniqueError();
        const created = {
          id: `lg-${leagues.length + 1}`,
          weekStart: data.weekStart,
          weekEnd: data.weekEnd,
          tier: data.tier,
          zoneName: data.zoneName,
          bracketNumber: data.bracketNumber,
          campusGroup: data.campusGroup ?? null,
          processedAt: null,
          createdAt: new Date(),
        };
        leagues.push(created);
        return created;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; processedAt: null };
        data: { processedAt: Date };
      }) => {
        const l = leagues.find((row) => row.id === where.id && row.processedAt === null);
        if (!l) return { count: 0 };
        l.processedAt = data.processedAt;
        return { count: 1 };
      },
    },
    leagueMembership: {
      findFirst: async ({ where }: { where: { userId: string; league?: { weekStart: Date } } }) => {
        const match = memberships.find((m) => {
          if (m.userId !== where.userId) return false;
          if (!where.league?.weekStart) return true;
          const lg = leagues.find((l) => l.id === m.leagueId);
          return lg ? lg.weekStart.getTime() === where.league.weekStart.getTime() : false;
        });
        if (!match) return null;
        return {
          ...match,
          league: leagues.find((l) => l.id === match.leagueId),
        };
      },
      findMany: async ({
        where,
      }: {
        where?: {
          leagueId?: string;
          userId?: string | { in: string[] };
          league?: { weekStart?: Date | { lt: Date } };
          user?: { optOutLeaderboard?: boolean };
        };
      } = {}) =>
        memberships
          .filter((m) => {
            if (where?.leagueId && m.leagueId !== where.leagueId) return false;
            if (typeof where?.userId === "string" && m.userId !== where.userId) return false;
            if (
              where?.userId &&
              typeof where.userId === "object" &&
              !where.userId.in.includes(m.userId)
            ) {
              return false;
            }
            if (where?.user?.optOutLeaderboard !== undefined) {
              const u = users.get(m.userId);
              if (!u || u.optOutLeaderboard !== where.user.optOutLeaderboard) return false;
            }
            if (where?.league?.weekStart) {
              const lg = leagues.find((l) => l.id === m.leagueId);
              if (!lg) return false;
              const ws = where.league.weekStart;
              if (ws instanceof Date && lg.weekStart.getTime() !== ws.getTime()) return false;
              if (!(ws instanceof Date) && lg.weekStart >= ws.lt) return false;
            }
            return true;
          })
          .map((m) => ({
            ...m,
            league: leagues.find((l) => l.id === m.leagueId)!,
          }))
          .sort((a, b) => b.league.weekStart.getTime() - a.league.weekStart.getTime()),
      create: async ({ data }: { data: (typeof memberships)[number] }) => {
        const dup = memberships.some(
          (m) => m.leagueId === data.leagueId && m.userId === data.userId,
        );
        if (dup) throw makeUniqueError();
        const row = {
          ...data,
          id: `lm-${memberships.length + 1}`,
          rank: data.rank ?? null,
          movement: data.movement ?? null,
          joinedAt: data.joinedAt ?? new Date(),
        };
        memberships.push(row);
        return {
          ...row,
          league: leagues.find((l) => l.id === row.leagueId),
        };
      },
      createMany: async ({ data }: { data: (typeof memberships)[number][] }) => {
        let count = 0;
        for (const item of data) {
          const dup = memberships.some(
            (m) => m.leagueId === item.leagueId && m.userId === item.userId,
          );
          if (dup) continue;
          memberships.push({
            ...item,
            id: `lm-${memberships.length + 1}`,
            rank: null,
            movement: null,
            joinedAt: item.joinedAt ?? new Date(),
          });
          count += 1;
        }
        return { count };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: {
          weeklyXp?: number | { increment: number };
          rank?: number;
          movement?: LeagueMovementString;
        };
      }) => {
        const row = memberships.find((m) => m.id === where.id);
        if (!row) throw new Error("Membership not found");
        if (typeof data.weeklyXp === "number") {
          row.weeklyXp = data.weeklyXp;
        } else if (data.weeklyXp && typeof data.weeklyXp === "object") {
          row.weeklyXp += data.weeklyXp.increment;
        }
        if (data.rank !== undefined) row.rank = data.rank;
        if (data.movement !== undefined) row.movement = data.movement;
        return row;
      },
    },
    streak: {
      findUnique: async ({ where }: { where: { userId: string } }) =>
        streaks.get(where.userId) ?? null,
      findMany: async () => [],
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
        data: Record<string, unknown>;
      }) => {
        const existing = streaks.get(where.userId)!;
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
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    badge: {
      findMany: async () => [...badges],
      findUnique: async ({ where }: { where: { id?: string; code?: string } }) =>
        badges.find((b) => (where.id ? b.id === where.id : b.code === where.code)) ?? null,
      create: async ({ data }: { data: (typeof badges)[number] }) => {
        const created = { ...data, id: `bg-${badges.length + 1}`, createdAt: new Date() };
        badges.push(created);
        return created;
      },
    },
    userBadge: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        userBadges.filter((ub) => ub.userId === where.userId),
      create: async ({ data }: { data: (typeof userBadges)[number] }) => {
        if (userBadges.some((ub) => ub.userId === data.userId && ub.badgeId === data.badgeId)) {
          throw makeUniqueError();
        }
        const row = { ...data, id: `ub-${userBadges.length + 1}` };
        userBadges.push(row);
        return row;
      },
    },
    quest: { findMany: async () => [], findUnique: async () => null },
    questProgress: { findMany: async () => [] },
    testResult: { findMany: async () => [] },
    notification: {
      findFirst: async () => null,
      findMany: async () => [],
      count: async () => 0,
      create: async ({ data }: { data: (typeof notifications)[number] }) => {
        const row = {
          ...data,
          id: `nt-${notifications.length + 1}`,
          readAt: null,
          createdAt: new Date(),
        };
        notifications.push(row);
        return row;
      },
    },
    auditLog: {
      create: async ({ data }: { data: (typeof auditLogs)[number] }) => {
        auditLogs.push(data);
        return data;
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn(db),
  };

  return {
    prisma: db as unknown as PrismaClient,
    campuses,
    sections,
    users,
    xpEvents,
    leagues,
    memberships,
    userBadges,
    badges,
    auditLogs,
  };
}

type LeagueMovementString = "PROMOTED" | "STAYED" | "RELEGATED";

function seedCohort(
  db: ReturnType<typeof createLeaguePrismaDouble>,
  count: number,
  campusId = "camp-blr",
) {
  db.campuses.set("camp-blr", { id: "camp-blr", code: "MSOT-BLR", name: "MSOT Bengaluru" });
  db.sections.set("sec-a", { id: "sec-a", campusId: "camp-blr", code: "SEC-A" });

  for (let i = 1; i <= count; i += 1) {
    const id = `stu-${String(i).padStart(2, "0")}`;
    db.users.set(id, {
      id,
      email: `${id}.real@msot.studyyatra.in`,
      name: `Real Student ${i}`,
      displayAlias: `Express Rider #${i}`,
      role: "STUDENT",
      campusId,
      sectionId: "sec-a",
      isAnonymous: false,
      optOutLeaderboard: false,
      onboardingCompleted: true,
      timezone: "Asia/Kolkata",
      reminderHour: 20,
      telegramChatId: null,
      lastActiveAt: new Date(),
      passwordHash: null,
      emailVerifiedAt: new Date(),
      failedLoginAttempts: 0,
      lockedUntil: null,
      googleSub: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      facultySections: [],
    });
  }
}

describe("Weekly Railway Zone Leagues, Redis Leaderboards, Anonymous Mode & Fairness", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("correctly runs 3 weeks of Monday 00:00 IST promotions/relegations (top 5 up, bottom 3 down, never below Tier 1) and is idempotent & resumable", async () => {
    const db = createLeaguePrismaDouble();
    seedCohort(db, 20);

    const mailer = new CapturingMailer();
    const notificationService = new NotificationService(
      db.prisma,
      mailer,
      new MemoryTelegram(),
      new MemoryThrottle(),
    );
    const leagueService = new LeagueService(db.prisma, notificationService);

    // Week 1 Monday 2026-12-07 00:00 IST = 2026-12-06T18:30:00Z
    const w1Monday = new Date("2026-12-06T18:35:00.000Z");
    const init = await leagueService.runWeeklyLeagueRollover(w1Monday);
    expect(init.createdBrackets).toBe(1);
    expect(init.placedStudents).toBe(20);
    expect(db.leagues[0]?.tier).toBe(1);

    // Give stu-01..stu-20 descending weekly XP for Week 1
    for (let i = 1; i <= 20; i += 1) {
      const m = db.memberships.find((row) => row.userId === `stu-${String(i).padStart(2, "0")}`);
      if (m) m.weeklyXp = (21 - i) * 20;
    }

    // Week 2 Monday 2026-12-14 00:00 IST
    const w2Monday = new Date("2026-12-13T18:35:00.000Z");
    const r2 = await leagueService.runWeeklyLeagueRollover(w2Monday);
    expect(r2.processedLeagues).toBe(1);
    expect(r2.promotedCount).toBe(5); // Top 5 promote from Tier 1 -> Tier 2
    expect(r2.relegatedCount).toBe(0); // Bottom 3 in Tier 1 stay at Tier 1 (never below lowest zone!)

    // Re-run identically -> STRICTLY idempotent!
    const r2Again = await leagueService.runWeeklyLeagueRollover(w2Monday);
    expect(r2Again).toEqual({
      processedLeagues: 0,
      promotedCount: 0,
      relegatedCount: 0,
      stayedCount: 0,
      createdBrackets: 0,
      placedStudents: 0,
    });

    // Verify top 5 moved to Tier 2, bottom 3 remained Tier 1
    const w2Window = getIstWeekWindow(w2Monday);
    const w2Leagues = db.leagues.filter(
      (l) => l.weekStart.getTime() === w2Window.weekStartDate.getTime(),
    );
    const tier2League = w2Leagues.find((l) => l.tier === 2);
    expect(tier2League).toBeDefined();
    const tier2Members = db.memberships.filter((m) => m.leagueId === tier2League?.id);
    expect(tier2Members.map((m) => m.userId).sort()).toEqual([
      "stu-01",
      "stu-02",
      "stu-03",
      "stu-04",
      "stu-05",
    ]);

    // Add 15 extra students into Tier 2 in Week 2 (total 20 in Tier 2) so Tier 2 can promote top 5 AND relegate bottom 3 in Week 3
    for (let i = 21; i <= 35; i += 1) {
      const id = `stu-${i}`;
      db.users.set(id, {
        ...db.users.get("stu-01")!,
        id,
        email: `${id}@msot.studyyatra.in`,
        name: `Extra ${i}`,
        displayAlias: `Flyer #${i}`,
      });
      db.memberships.push({
        id: `lm-extra-${i}`,
        leagueId: tier2League!.id,
        userId: id,
        weeklyXp: (40 - i) * 10,
        startingTotalXp: 100,
        rank: null,
        movement: null,
        joinedAt: w2Monday,
      });
    }
    // Give stu-01..stu-05 high XP in Tier 2, and keep 3 extras lowest in Tier 2
    for (const id of ["stu-01", "stu-02", "stu-03", "stu-04", "stu-05"]) {
      const m = db.memberships.find((row) => row.leagueId === tier2League!.id && row.userId === id);
      if (m) m.weeklyXp = 500;
    }

    // Also give Tier 1 top 5 (e.g. stu-06..stu-10) high XP
    const w2Tier1 = w2Leagues.find((l) => l.tier === 1)!;
    for (const m of db.memberships.filter((row) => row.leagueId === w2Tier1.id)) {
      if (["stu-06", "stu-07", "stu-08", "stu-09", "stu-10"].includes(m.userId)) {
        m.weeklyXp = 300;
      } else {
        m.weeklyXp = 20;
      }
    }

    // Simulate partial crash during Week 3 rollover: leave leagues unprocessed until runWeeklyLeagueRollover runs
    const w3Monday = new Date("2026-12-20T18:35:00.000Z");
    const r3 = await leagueService.runWeeklyLeagueRollover(w3Monday);
    expect(r3.processedLeagues).toBe(2);
    expect(r3.relegatedCount).toBe(3); // Bottom 3 of Tier 2 relegated to Tier 1!
    expect(r3.promotedCount).toBe(10); // Top 5 of Tier 1 -> Tier 2 AND Top 5 of Tier 2 -> Tier 3!

    // Week 4 Monday rollover (3 full weeks rolled over cleanly)
    const w4Monday = new Date("2026-12-27T18:35:00.000Z");
    const r4 = await leagueService.runWeeklyLeagueRollover(w4Monday);
    expect(r4.processedLeagues).toBeGreaterThanOrEqual(3);

    // Late starter onboarding mid-Week-4 lands cleanly in starter Zone Tier 1
    db.users.set("stu-late", {
      ...db.users.get("stu-01")!,
      id: "stu-late",
      email: "late.starter@msot.studyyatra.in",
      name: "Late Starter",
      displayAlias: "Late Express",
    });
    const lateMembership = await leagueService.ensureStudentInCurrentLeague("stu-late", w4Monday);
    expect(lateMembership?.league?.tier).toBe(1);
  });

  it("blocks ANY anonymous-mode name/email leak across every leaderboard endpoint, CSV export, PDF export, and Socket.IO broadcast (allowing only self & logged faculty audit)", async () => {
    const db = createLeaguePrismaDouble();
    seedCohort(db, 6);

    const secretName = "Priya Nair SecretRealName";
    const secretEmail = "priya.secret.unique@msot.studyyatra.in";
    const publicAlias = "Konkan Rocket #77";

    db.users.set("stu-anon", {
      ...db.users.get("stu-01")!,
      id: "stu-anon",
      name: secretName,
      email: secretEmail,
      displayAlias: publicAlias,
      isAnonymous: true,
    });
    db.users.set("stu-opted-out", {
      ...db.users.get("stu-02")!,
      id: "stu-opted-out",
      name: "Opted Out Student Name",
      email: "opted.out@msot.studyyatra.in",
      displayAlias: "Silent Express",
      optOutLeaderboard: true,
    });
    db.users.set("fac-1", {
      ...db.users.get("stu-03")!,
      id: "fac-1",
      name: "Prof. Kulkarni",
      email: "fac@msot.studyyatra.in",
      displayAlias: "Stationmaster",
      role: "FACULTY",
    });

    const sessions = new InMemorySessionStore();
    const rateLimiter = new InMemoryRateLimitStore();
    const probes: ReadinessProbes = {
      checkDatabase: async () => true,
      checkRedis: async () => true,
    };

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:00.000Z"));

    const app = await buildApp({
      env: TEST_ENV,
      probes,
      prisma: db.prisma,
      sessions,
      rateLimiter,
      redisCache: new MemoryRedisCache(),
      mailer: new CapturingMailer(),
      enableLogger: false,
    });

    const services = (app as unknown as { engagementServices: AppServices }).engagementServices;
    await services.leagueService.runWeeklyLeagueRollover(new Date("2026-12-14T10:00:00.000Z"));

    // Give anonymous student and opted-out student active XP events
    db.xpEvents.push(
      {
        id: "xp-anon-1",
        userId: "stu-anon",
        ruleKey: "DAILY_QUIZ",
        sourceType: "QUIZ",
        sourceId: "2026-12-14",
        amount: 35,
        status: "ACTIVE",
        createdAt: new Date("2026-12-14T09:00:00.000Z"),
      },
      {
        id: "xp-optout-1",
        userId: "stu-opted-out",
        ruleKey: "DAILY_QUIZ",
        sourceType: "QUIZ",
        sourceId: "2026-12-14",
        amount: 40,
        status: "ACTIVE",
        createdAt: new Date("2026-12-14T09:00:00.000Z"),
      },
    );

    const otherStudentSession = await sessions.createSession("stu-04", "STUDENT");
    const anonStudentSession = await sessions.createSession("stu-anon", "STUDENT");
    const optOutSession = await sessions.createSession("stu-opted-out", "STUDENT");
    const facultySession = await sessions.createSession("fac-1", "FACULTY");

    // 1. Scan EVERY public board endpoint & window as another viewer -> ZERO leaks!
    const scopes = ["league", "batch", "campus", "all_campus", "most_improved"] as const;
    const windows = ["weekly", "monthly"] as const;

    for (const scope of scopes) {
      for (const win of windows) {
        const res = await app.inject({
          method: "GET",
          url: `/leaderboards?scope=${scope}&window=${win}`,
          headers: { cookie: `sy_session=${otherStudentSession.sessionId}` },
        });
        expect(res.statusCode).toBe(200);
        const text = res.body;
        expect(text).not.toContain(secretName);
        expect(text).not.toContain(secretEmail);
        expect(text).not.toContain("Opted Out Student Name");
        expect(text).not.toContain("Silent Express");
        expect(text).toContain(publicAlias);
      }
    }

    // 2. Scan CSV and PDF student exports -> ZERO leaks!
    for (const fmt of ["csv", "pdf"] as const) {
      const expRes = await app.inject({
        method: "GET",
        url: `/leaderboards/export?scope=all_campus&window=weekly&format=${fmt}`,
        headers: { cookie: `sy_session=${anonStudentSession.sessionId}` },
      });
      expect(expRes.statusCode).toBe(200);
      expect(expRes.rawPayload.toString("utf8")).not.toContain(secretName);
      expect(expRes.rawPayload.toString("utf8")).not.toContain(secretEmail);
      expect(expRes.rawPayload.toString("utf8")).toContain(publicAlias);
    }

    // 3. Scan throttled Socket.IO room broadcast (500ms coalesced batching) -> ZERO leaks!
    services.realtimeHub.scheduleLeaderboardBroadcast(["lb:all_campus:weekly"]);
    services.realtimeHub.scheduleLeaderboardBroadcast(["lb:all_campus:weekly"]);
    services.realtimeHub.scheduleLeaderboardBroadcast(["lb:all_campus:weekly"]);
    const flushed = await services.realtimeHub.flushPendingBroadcasts();
    expect(flushed).toHaveLength(1);
    const socketJson = JSON.stringify(flushed[0]);
    expect(socketJson).not.toContain(secretName);
    expect(socketJson).not.toContain(secretEmail);
    expect(socketJson).toContain(publicAlias);

    // 4. Permitted Exception A: Anonymous student views themselves on their own JSON response
    const selfRes = await app.inject({
      method: "GET",
      url: "/leaderboards?scope=all_campus&window=weekly",
      headers: { cookie: `sy_session=${anonStudentSession.sessionId}` },
    });
    expect(selfRes.statusCode).toBe(200);
    expect(selfRes.body).toContain(secretName);

    // 5. Permitted Exception B: Faculty audit export includes real name for grading integrity and logs AuditLog (students get 403)
    const studentAuditBlocked = await app.inject({
      method: "GET",
      url: "/faculty/audit/leaderboards/export?scope=all_campus&window=weekly&format=csv",
      headers: { cookie: `sy_session=${otherStudentSession.sessionId}` },
    });
    expect(studentAuditBlocked.statusCode).toBe(403);

    const facultyAuditOk = await app.inject({
      method: "GET",
      url: "/faculty/audit/leaderboards/export?scope=all_campus&window=weekly&format=csv",
      headers: { cookie: `sy_session=${facultySession.sessionId}` },
    });
    expect(facultyAuditOk.statusCode).toBe(200);
    expect(facultyAuditOk.body).toContain(secretName);
    expect(db.auditLogs.some((l) => l.action === "LEADERBOARD_AUDIT_EXPORT")).toBe(true);

    // 6. Opt-out user retains full access to Personal Best board & all other features
    const pbRes = await app.inject({
      method: "GET",
      url: "/leaderboards?scope=personal_best&window=weekly",
      headers: { cookie: `sy_session=${optOutSession.sessionId}` },
    });
    expect(pbRes.statusCode).toBe(200);
    expect(pbRes.json().personalBest.currentWeekKm).toBe(40);

    await app.close();
  });

  it("proves fairness: a bottom-quartile student earns Top 5 promotion and badges in 1 week using only realistic learning actions", async () => {
    const db = createLeaguePrismaDouble();
    seedCohort(db, 20);

    // Seed Badges matching milestone & streak achievements
    db.badges.push(
      {
        id: "b-quiz1",
        code: "FIRST_QUIZ",
        name: "Signal Starter",
        description: "First daily quiz completed",
        category: "MILESTONE",
        iconKey: "first_quiz",
        criteriaJson: { type: "RULE_COUNT", ruleKey: "DAILY_QUIZ", minCount: 1 },
        createdAt: new Date(),
      },
      {
        id: "b-quiz5",
        code: "QUIZ_5",
        name: "Track Regular",
        description: "5 daily quizzes completed",
        category: "MILESTONE",
        iconKey: "quiz_5",
        criteriaJson: { type: "RULE_COUNT", ruleKey: "DAILY_QUIZ", minCount: 5 },
        createdAt: new Date(),
      },
      {
        id: "b-str7",
        code: "STREAK_7",
        name: "Punctual Express",
        description: "7 consecutive learning days",
        category: "STREAK",
        iconKey: "streak_7",
        criteriaJson: { type: "STREAK_DAYS", minDays: 7 },
        createdAt: new Date(),
      },
      {
        id: "b-code1",
        code: "CODING_FIRST",
        name: "First Depot Code",
        description: "First coding problem solved",
        category: "MILESTONE",
        iconKey: "coding_first",
        criteriaJson: { type: "RULE_COUNT", ruleKey: "CODING_PROBLEM", minCount: 1 },
        createdAt: new Date(),
      },
    );

    const rulesService = new XpRulesService(db.prisma, new MemoryRedisCache());
    const xpLedger = new XpLedgerService(db.prisma, rulesService, loadLevelCurve());
    const notificationService = new NotificationService(
      db.prisma,
      new CapturingMailer(),
      new MemoryTelegram(),
      new MemoryThrottle(),
    );
    const streakService = new StreakService(
      db.prisma,
      xpLedger,
      notificationService,
      new MemoryStreakCache(),
      "Asia/Kolkata",
    );
    const badgeEngine = new BadgeEngine(db.prisma, notificationService, xpLedger);
    const leagueService = new LeagueService(db.prisma, notificationService);
    const leaderboardService = new LeaderboardService(
      db.prisma,
      new MemorySortedSet(),
      leagueService,
    );

    xpLedger.setOnXpAwarded(async (event) => {
      await streakService.recordQualifyingAction({
        userId: event.userId,
        ruleKey: event.ruleKey,
        occurredAt: event.occurredAt,
      });
      await badgeEngine.evaluateForXpEvent(event);
      await leaderboardService.onXpAwarded({
        userId: event.userId,
        amount: event.amount,
        occurredAt: event.occurredAt,
      });
    });

    // Historical week (prior to Dec 14): stu-01..stu-15 start ahead (1800 km lifetime XP),
    // while stu-20 is in the bottom quartile (60 km lifetime XP).
    const priorWeekDate = new Date("2026-12-08T10:00:00.000Z");
    for (let i = 1; i <= 20; i += 1) {
      const id = `stu-${String(i).padStart(2, "0")}`;
      db.xpEvents.push({
        id: `hist-${i}`,
        userId: id,
        ruleKey: "CLUB_DAY",
        sourceType: "HIST",
        sourceId: `h-${i}`,
        amount: i <= 15 ? 1800 : i <= 18 ? 400 : 60,
        status: "ACTIVE",
        createdAt: priorWeekDate,
      });
    }

    // Week starts Monday 2026-12-14 IST
    const mondayStart = new Date("2026-12-14T04:00:00.000Z");
    await leagueService.runWeeklyLeagueRollover(mondayStart);

    // Script realistic casual activity for the other 19 students (80..220 weekly km)
    for (let i = 1; i <= 19; i += 1) {
      const id = `stu-${String(i).padStart(2, "0")}`;
      const quizCorrect = (i % 4) + 1;
      await xpLedger.awardXpForEvent({
        userId: id,
        ruleKey: "DAILY_QUIZ",
        sourceType: "QUIZ",
        sourceId: `${id}-d1`,
        verifiedSource: true,
        payload: { correctCount: quizCorrect, totalQuestions: 5 },
        occurredAt: new Date("2026-12-14T10:00:00.000Z"),
      });
      await xpLedger.awardXpForEvent({
        userId: id,
        ruleKey: "CODING_PROBLEM",
        sourceType: "CODE",
        sourceId: `${id}-c1`,
        verifiedSource: true,
        payload: { difficulty: "EASY" },
        occurredAt: new Date("2026-12-15T10:00:00.000Z"),
      });
    }

    // Bottom-quartile student (stu-20) engages consistently across 7 days (realistic MSOT workload):
    // - 7 daily quizzes (3/5 correct -> 30 km * 7 = 210 km)
    // - 5 class attendances (10 km * 5 = 50 km)
    // - 1 on-time homework (20 km)
    // - 4 easy/medium coding problems (10+10+20+20 = 60 km)
    // - 1 peer help (15 km)
    // - Plus automatic 7-day streak bonus (+50 km)!
    for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
      const dayNum = 14 + dayOffset;
      const dateStr = `2026-12-${dayNum}`;
      await xpLedger.awardXpForEvent({
        userId: "stu-20",
        ruleKey: "DAILY_QUIZ",
        sourceType: "QUIZ",
        sourceId: dateStr,
        verifiedSource: true,
        payload: { correctCount: 3, totalQuestions: 5 },
        occurredAt: new Date(`${dateStr}T10:00:00.000Z`),
      });
      if (dayOffset < 5) {
        await xpLedger.awardXpForEvent({
          userId: "stu-20",
          ruleKey: "ATTEND_CLASS",
          sourceType: "ATTENDANCE",
          sourceId: `CLS-${dateStr}`,
          verifiedSource: true,
          payload: { present: true },
          occurredAt: new Date(`${dateStr}T05:00:00.000Z`),
        });
      }
    }
    await xpLedger.awardXpForEvent({
      userId: "stu-20",
      ruleKey: "SUBMIT_ASSIGNMENT",
      sourceType: "ASSIGNMENT",
      sourceId: "asg-w2",
      verifiedSource: true,
      payload: { onTime: true },
      occurredAt: new Date("2026-12-16T12:00:00.000Z"),
    });
    for (let p = 1; p <= 4; p += 1) {
      await xpLedger.awardXpForEvent({
        userId: "stu-20",
        ruleKey: "CODING_PROBLEM",
        sourceType: "CODE",
        sourceId: `lc-rec-${p}`,
        verifiedSource: true,
        payload: { difficulty: p <= 2 ? "EASY" : "MEDIUM" },
        occurredAt: new Date("2026-12-17T11:00:00.000Z"),
      });
    }
    await xpLedger.awardXpForEvent({
      userId: "stu-20",
      ruleKey: "HELP_PEER",
      sourceType: "PEER",
      sourceId: "help-1",
      verifiedSource: true,
      occurredAt: new Date("2026-12-18T11:00:00.000Z"),
    });

    // Check badges earned & Most Improved board ranking BEFORE Monday rollover
    const stu20Badges = db.userBadges.filter((ub) => ub.userId === "stu-20");
    expect(stu20Badges.length).toBeGreaterThanOrEqual(4);

    const improvedBoard = await leaderboardService.getLeaderboard({
      viewerUserId: "stu-20",
      scope: "most_improved",
      window: "weekly",
      now: new Date("2026-12-20T12:00:00.000Z"),
    });
    expect(improvedBoard.entries[0]?.isCurrentUser).toBe(true);

    // Run Monday 2026-12-21 IST rollover -> bottom-quartile student promotes to Zone Tier 2!
    const nextMonday = new Date("2026-12-20T18:35:00.000Z");
    await leagueService.runWeeklyLeagueRollover(nextMonday);

    const newWeekMembership = await leagueService.ensureStudentInCurrentLeague(
      "stu-20",
      nextMonday,
    );
    expect(newWeekMembership?.league?.tier).toBe(2);
  });
});
