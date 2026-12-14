import type { PrismaClient } from "@prisma/client";
import { QUALIFYING_STREAK_RULE_KEYS } from "@studyyatra/shared";
import type { FastifyBaseLogger } from "fastify";
import type { Redis } from "ioredis";
import type { NotificationService } from "./notificationService.js";
import type { XpLedgerService } from "./xpLedgerService.js";

export const MONTHLY_FREEZE_ALLOWANCE = 2;
export const STREAK_BONUS_TARGET_DAYS = 7;

export interface CachedStreakState {
  currentStreak: number;
  longestStreak: number;
  lastQualifiedDateKey: string | null;
  bonusAwardedAtStreak: number;
  streakCycleNumber: number;
  updatedAt: string;
}

export interface StreakCacheStore {
  get(userId: string): Promise<CachedStreakState | null>;
  set(userId: string, state: CachedStreakState): Promise<void>;
  del(userId: string): Promise<void>;
}

export class RedisStreakCacheStore implements StreakCacheStore {
  private static readonly TTL_SECONDS = 60 * 60 * 24 * 7;

  constructor(private readonly redis: Redis) {}

  public async get(userId: string): Promise<CachedStreakState | null> {
    const raw = await this.redis.get(`sy:streak:${userId}`);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as CachedStreakState;
    } catch {
      return null;
    }
  }

  public async set(userId: string, state: CachedStreakState): Promise<void> {
    await this.redis.set(
      `sy:streak:${userId}`,
      JSON.stringify(state),
      "EX",
      RedisStreakCacheStore.TTL_SECONDS,
    );
  }

  public async del(userId: string): Promise<void> {
    await this.redis.del(`sy:streak:${userId}`);
  }
}

export function toLocalDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function toLocalHour(date: Date, timeZone: string): number {
  const rawHour = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    hour12: false,
  }).format(date);
  const parsed = Number.parseInt(rawHour, 10);
  if (!Number.isFinite(parsed) || parsed === 24) {
    return 0;
  }
  return parsed;
}

export function toLocalMonthKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

export function toUtcDateOnly(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

export function dateOnlyToKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const ms = toUtcDateOnly(dateKey).getTime() + deltaDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function diffLocalDays(fromKey: string, toKey: string): number {
  const fromMs = toUtcDateOnly(fromKey).getTime();
  const toMs = toUtcDateOnly(toKey).getTime();
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function isQualifyingStreakRule(ruleKey: string): boolean {
  return (QUALIFYING_STREAK_RULE_KEYS as readonly string[]).includes(ruleKey);
}

export interface RecordStreakResult {
  qualified: boolean;
  currentStreak: number;
  longestStreak: number;
  freezeConsumed: boolean;
  frozenDates: string[];
  streakReset: boolean;
  bonusAwarded: boolean;
  bonusAmount: number;
}

export interface StreakSummary {
  currentStreak: number;
  longestStreak: number;
  lastQualifiedDateKey: string | null;
  bonusAwardedAtStreak: number;
  bonusClaimedThisCycle: boolean;
  streakCycleNumber: number;
  freezesAvailableThisMonth: number;
  freezesUsedThisMonth: number;
  frozenDatesThisMonth: string[];
  qualifiedToday: boolean;
  timezone: string;
}

export class StreakService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly xpLedger: XpLedgerService,
    private readonly notificationService: NotificationService,
    private readonly cacheStore: StreakCacheStore,
    private readonly defaultTimeZone = "Asia/Kolkata",
    private readonly logger?: FastifyBaseLogger,
  ) {}

  public async ensureMonthlyFreezes(userId: string, monthKey: string): Promise<void> {
    const existingCount = await this.prisma.freezeToken.count({
      where: { userId, monthKey },
    });

    const missing = MONTHLY_FREEZE_ALLOWANCE - existingCount;
    if (missing <= 0) {
      return;
    }

    await this.prisma.freezeToken.createMany({
      data: Array.from({ length: missing }, () => ({
        userId,
        monthKey,
        grantedReason: "Monthly Chai Break Allowance",
      })),
    });
  }

  public async recordQualifyingAction(params: {
    userId: string;
    ruleKey: string;
    occurredAt?: Date;
  }): Promise<RecordStreakResult> {
    if (!isQualifyingStreakRule(params.ruleKey)) {
      const existing = await this.prisma.streak.findUnique({ where: { userId: params.userId } });
      return {
        qualified: false,
        currentStreak: existing?.currentStreak ?? 0,
        longestStreak: existing?.longestStreak ?? 0,
        freezeConsumed: false,
        frozenDates: [],
        streakReset: false,
        bonusAwarded: false,
        bonusAmount: 0,
      };
    }

    const occurredAt = params.occurredAt ?? new Date();
    const user = await this.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true, timezone: true },
    });
    const timeZone = user?.timezone || this.defaultTimeZone;
    const actionDateKey = toLocalDateKey(occurredAt, timeZone);
    const currentMonthKey = toLocalMonthKey(actionDateKey);

    await this.ensureMonthlyFreezes(params.userId, currentMonthKey);

    let streak = await this.prisma.streak.findUnique({
      where: { userId: params.userId },
    });

    if (!streak) {
      streak = await this.prisma.streak.create({
        data: {
          userId: params.userId,
          currentStreak: 0,
          longestStreak: 0,
          bonusAwardedAtStreak: 0,
          streakCycleNumber: 1,
        },
      });
    }

    const lastKey = streak.lastQualifiedDate ? dateOnlyToKey(streak.lastQualifiedDate) : null;
    let nextStreak = streak.currentStreak;
    let nextLongest = streak.longestStreak;
    let nextBonusAt = streak.bonusAwardedAtStreak;
    let nextCycle = streak.streakCycleNumber;
    const newlyFrozenDates: string[] = [];
    let streakReset = false;

    if (lastKey === null) {
      nextStreak = 1;
      nextLongest = Math.max(nextLongest, 1);
      nextBonusAt = 0;
    } else {
      const dayDiff = diffLocalDays(lastKey, actionDateKey);
      if (dayDiff <= 0) {
        await this.syncCache(params.userId, {
          currentStreak: streak.currentStreak,
          longestStreak: streak.longestStreak,
          lastQualifiedDateKey: lastKey,
          bonusAwardedAtStreak: streak.bonusAwardedAtStreak,
          streakCycleNumber: streak.streakCycleNumber,
          updatedAt: new Date().toISOString(),
        });
        return {
          qualified: true,
          currentStreak: streak.currentStreak,
          longestStreak: streak.longestStreak,
          freezeConsumed: false,
          frozenDates: [],
          streakReset: false,
          bonusAwarded: false,
          bonusAmount: 0,
        };
      }

      if (dayDiff === 1) {
        nextStreak = streak.currentStreak + 1;
        nextLongest = Math.max(nextLongest, nextStreak);
      } else {
        const missedKeys: string[] = [];
        for (let offset = 1; offset < dayDiff; offset += 1) {
          missedKeys.push(addDaysToDateKey(lastKey, offset));
        }

        const bridgeResult = await this.tryBridgeMissedDates({
          userId: params.userId,
          missedKeys,
          usedAt: occurredAt,
        });

        if (bridgeResult.bridged) {
          newlyFrozenDates.push(...bridgeResult.consumedDates);
          nextStreak = streak.currentStreak + 1;
          nextLongest = Math.max(nextLongest, nextStreak);
        } else {
          streakReset = streak.currentStreak > 0;
          nextStreak = 1;
          nextLongest = Math.max(nextLongest, 1);
          nextCycle = streak.streakCycleNumber + (streakReset ? 1 : 0);
          nextBonusAt = 0;
        }
      }
    }

    const updated = await this.prisma.streak.update({
      where: { userId: params.userId },
      data: {
        currentStreak: nextStreak,
        longestStreak: nextLongest,
        lastQualifiedDate: toUtcDateOnly(actionDateKey),
        bonusAwardedAtStreak: nextBonusAt,
        streakCycleNumber: nextCycle,
      },
    });

    await this.syncCache(params.userId, {
      currentStreak: updated.currentStreak,
      longestStreak: updated.longestStreak,
      lastQualifiedDateKey: actionDateKey,
      bonusAwardedAtStreak: updated.bonusAwardedAtStreak,
      streakCycleNumber: updated.streakCycleNumber,
      updatedAt: new Date().toISOString(),
    });

    if (newlyFrozenDates.length > 0) {
      const remaining = await this.prisma.freezeToken.count({
        where: { userId: params.userId, monthKey: currentMonthKey, usedAt: null },
      });
      await this.notificationService.dispatchNotification({
        userId: params.userId,
        type: "CHAI_BREAK_USED",
        localDateKey: actionDateKey,
        title: "Chai Break saved your streak!",
        body: `Your station took a Chai Break pass for ${newlyFrozenDates.join(", ")} so your ${updated.currentStreak}-day train stayed on time. ${remaining} Chai Break${remaining === 1 ? "" : "s"} remaining this month.`,
        sendEmail: true,
        sendTelegram: true,
      });
    }

    if (streakReset) {
      await this.notificationService.dispatchNotification({
        userId: params.userId,
        type: "STREAK_FRESH_START",
        localDateKey: actionDateKey,
        title: "All aboard a fresh express!",
        body: `Welcome back to the StudyYatra platform! You're on Day 1 of a fresh run (your personal best remains ${updated.longestStreak} days).`,
        sendEmail: false,
        sendTelegram: true,
      });
    }

    let bonusAwarded = false;
    let bonusAmount = 0;

    if (
      updated.currentStreak >= STREAK_BONUS_TARGET_DAYS &&
      updated.bonusAwardedAtStreak < STREAK_BONUS_TARGET_DAYS
    ) {
      const bonusResult = await this.xpLedger.awardXpForEvent({
        userId: params.userId,
        ruleKey: "STREAK_BONUS",
        sourceType: "StreakCycle",
        sourceId: `${params.userId}:cycle-${updated.streakCycleNumber}`,
        verifiedSource: true,
        payload: {
          streakDays: updated.currentStreak,
          lastBonusStreakDays: updated.bonusAwardedAtStreak,
        },
        occurredAt,
      });

      if (bonusResult.awarded) {
        bonusAwarded = true;
        bonusAmount = bonusResult.amount;
        await this.prisma.streak.update({
          where: { userId: params.userId },
          data: { bonusAwardedAtStreak: STREAK_BONUS_TARGET_DAYS },
        });
        await this.syncCache(params.userId, {
          currentStreak: updated.currentStreak,
          longestStreak: updated.longestStreak,
          lastQualifiedDateKey: actionDateKey,
          bonusAwardedAtStreak: STREAK_BONUS_TARGET_DAYS,
          streakCycleNumber: updated.streakCycleNumber,
          updatedAt: new Date().toISOString(),
        });
        await this.notificationService.dispatchNotification({
          userId: params.userId,
          type: "STREAK_BONUS_EARNED",
          localDateKey: actionDateKey,
          title: `7-Day Train on Time Bonus (+${bonusResult.amount} km)!`,
          body: `Superb consistency! You completed 7 consecutive learning days and earned +${bonusResult.amount} bonus kilometres.`,
          sendEmail: true,
          sendTelegram: true,
        });
      }
    }

    return {
      qualified: true,
      currentStreak: updated.currentStreak,
      longestStreak: updated.longestStreak,
      freezeConsumed: newlyFrozenDates.length > 0,
      frozenDates: newlyFrozenDates,
      streakReset,
      bonusAwarded,
      bonusAmount,
    };
  }

  private async tryBridgeMissedDates(params: {
    userId: string;
    missedKeys: string[];
    usedAt: Date;
  }): Promise<{ bridged: boolean; consumedDates: string[] }> {
    const existingTokens = await this.prisma.freezeToken.findMany({
      where: {
        userId: params.userId,
        usedForDate: { in: params.missedKeys.map(toUtcDateOnly) },
      },
      select: { usedForDate: true },
    });
    const coveredSet = new Set(
      existingTokens
        .map((t) => (t.usedForDate ? dateOnlyToKey(t.usedForDate) : null))
        .filter((k): k is string => k !== null),
    );

    const uncovered = params.missedKeys.filter((k) => !coveredSet.has(k));
    if (uncovered.length === 0) {
      return { bridged: true, consumedDates: [] };
    }

    const months = Array.from(new Set(uncovered.map(toLocalMonthKey)));
    for (const m of months) {
      await this.ensureMonthlyFreezes(params.userId, m);
    }

    const availableTokens = await this.prisma.freezeToken.findMany({
      where: {
        userId: params.userId,
        monthKey: { in: months },
        usedAt: null,
      },
      orderBy: { createdAt: "asc" },
    });

    const tokensByMonth = new Map<string, string[]>();
    for (const tok of availableTokens) {
      const list = tokensByMonth.get(tok.monthKey) ?? [];
      list.push(tok.id);
      tokensByMonth.set(tok.monthKey, list);
    }

    const plannedAllocations: { tokenId: string; dateKey: string }[] = [];
    for (const dateKey of uncovered) {
      const m = toLocalMonthKey(dateKey);
      const bucket = tokensByMonth.get(m);
      const tokenId = bucket?.shift();
      if (!tokenId) {
        return { bridged: false, consumedDates: [] };
      }
      plannedAllocations.push({ tokenId, dateKey });
    }

    await this.prisma.$transaction(async (tx) => {
      for (const alloc of plannedAllocations) {
        const res = await tx.freezeToken.updateMany({
          where: { id: alloc.tokenId, usedAt: null },
          data: {
            usedForDate: toUtcDateOnly(alloc.dateKey),
            usedAt: params.usedAt,
          },
        });
        if (res.count !== 1) {
          throw new Error("Concurrent Chai Break consumption conflict");
        }
      }
    });

    return {
      bridged: true,
      consumedDates: plannedAllocations.map((a) => a.dateKey),
    };
  }

  /**
   * Nightly reconciliation job:
   * Checks every student with currentStreak > 0, consumes monthly Chai Break freezes
   * for uncovered missed days up through yesterday (local time), or resets streaks cleanly
   * when no freezes remain, and refreshes Redis caches from Postgres source of truth.
   */
  public async reconcileStreaks(now = new Date()): Promise<{
    checkedCount: number;
    freezesConsumedCount: number;
    streaksResetCount: number;
  }> {
    const activeStreaks = await this.prisma.streak.findMany({
      where: { currentStreak: { gt: 0 } },
      include: {
        user: {
          select: { id: true, timezone: true },
        },
      },
    });

    let freezesConsumedCount = 0;
    let streaksResetCount = 0;

    for (const streak of activeStreaks) {
      try {
        if (!streak.lastQualifiedDate) {
          continue;
        }
        const timeZone = streak.user.timezone || this.defaultTimeZone;
        const todayKey = toLocalDateKey(now, timeZone);
        const yesterdayKey = addDaysToDateKey(todayKey, -1);
        const lastKey = dateOnlyToKey(streak.lastQualifiedDate);
        const missedUntilYesterday = diffLocalDays(lastKey, yesterdayKey);

        if (missedUntilYesterday <= 0) {
          await this.syncCache(streak.userId, {
            currentStreak: streak.currentStreak,
            longestStreak: streak.longestStreak,
            lastQualifiedDateKey: lastKey,
            bonusAwardedAtStreak: streak.bonusAwardedAtStreak,
            streakCycleNumber: streak.streakCycleNumber,
            updatedAt: now.toISOString(),
          });
          continue;
        }

        const missedKeys: string[] = [];
        for (let offset = 1; offset <= missedUntilYesterday; offset += 1) {
          missedKeys.push(addDaysToDateKey(lastKey, offset));
        }

        const bridge = await this.tryBridgeMissedDates({
          userId: streak.userId,
          missedKeys,
          usedAt: now,
        });

        if (bridge.bridged) {
          if (bridge.consumedDates.length > 0) {
            freezesConsumedCount += bridge.consumedDates.length;
            const monthKey = toLocalMonthKey(todayKey);
            const remaining = await this.prisma.freezeToken.count({
              where: { userId: streak.userId, monthKey, usedAt: null },
            });
            await this.notificationService.dispatchNotification({
              userId: streak.userId,
              type: "CHAI_BREAK_USED",
              localDateKey: todayKey,
              title: "Chai Break kept your train on time!",
              body: `Nightly check automatically applied a Chai Break for ${bridge.consumedDates.join(", ")} to protect your ${streak.currentStreak}-day streak. ${remaining} Chai Break${remaining === 1 ? "" : "s"} left this month.`,
              sendEmail: true,
              sendTelegram: true,
            });
          }
          await this.syncCache(streak.userId, {
            currentStreak: streak.currentStreak,
            longestStreak: streak.longestStreak,
            lastQualifiedDateKey: lastKey,
            bonusAwardedAtStreak: streak.bonusAwardedAtStreak,
            streakCycleNumber: streak.streakCycleNumber,
            updatedAt: now.toISOString(),
          });
        } else {
          const previousStreak = streak.currentStreak;
          const updated = await this.prisma.streak.update({
            where: { userId: streak.userId },
            data: {
              currentStreak: 0,
              bonusAwardedAtStreak: 0,
              streakCycleNumber: streak.streakCycleNumber + 1,
            },
          });
          streaksResetCount += 1;
          await this.syncCache(streak.userId, {
            currentStreak: 0,
            longestStreak: updated.longestStreak,
            lastQualifiedDateKey: lastKey,
            bonusAwardedAtStreak: 0,
            streakCycleNumber: updated.streakCycleNumber,
            updatedAt: now.toISOString(),
          });
          await this.notificationService.dispatchNotification({
            userId: streak.userId,
            type: "STREAK_PAUSED",
            localDateKey: todayKey,
            title: "Train paused at the siding",
            body: `Your ${previousStreak}-day run paused because all monthly Chai Breaks were used. Whenever you jump back into today's quiz or coding station, your new express starts right away — no XP is ever deducted.`,
            sendEmail: false,
            sendTelegram: true,
          });
        }
      } catch (error: unknown) {
        this.logger?.warn({ err: error, userId: streak.userId }, "Streak reconciliation error");
      }
    }

    return {
      checkedCount: activeStreaks.length,
      freezesConsumedCount,
      streaksResetCount,
    };
  }

  public async sendScheduledRemindersAndNudges(now = new Date()): Promise<{
    remindersSent: number;
    nudgesSent: number;
  }> {
    const students = await this.prisma.user.findMany({
      where: { role: "STUDENT" },
      select: {
        id: true,
        timezone: true,
        reminderHour: true,
        streak: {
          select: {
            currentStreak: true,
            lastQualifiedDate: true,
          },
        },
      },
    });

    let remindersSent = 0;
    let nudgesSent = 0;

    for (const student of students) {
      const tz = student.timezone || this.defaultTimeZone;
      const todayKey = toLocalDateKey(now, tz);
      const localHour = toLocalHour(now, tz);
      const lastKey = student.streak?.lastQualifiedDate
        ? dateOnlyToKey(student.streak.lastQualifiedDate)
        : null;

      if (lastKey === todayKey) {
        continue;
      }

      const reminderRes = await this.notificationService.sendDailyReminderIfDue({
        userId: student.id,
        localDateKey: todayKey,
        localHour,
        preferredHour: student.reminderHour,
      });
      if (reminderRes.sent) {
        remindersSent += 1;
      }

      const currentStreak = student.streak?.currentStreak ?? 0;
      if (currentStreak > 0 && localHour >= 21) {
        const monthKey = toLocalMonthKey(todayKey);
        await this.ensureMonthlyFreezes(student.id, monthKey);
        const freezesRemaining = await this.prisma.freezeToken.count({
          where: { userId: student.id, monthKey, usedAt: null },
        });
        const nudgeRes = await this.notificationService.sendStreakEndingNudge({
          userId: student.id,
          localDateKey: todayKey,
          currentStreak,
          freezesRemaining,
        });
        if (nudgeRes.sent) {
          nudgesSent += 1;
        }
      }
    }

    return { remindersSent, nudgesSent };
  }

  public async getStreakSummary(userId: string, now = new Date()): Promise<StreakSummary> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    const timezone = user?.timezone || this.defaultTimeZone;
    const todayKey = toLocalDateKey(now, timezone);
    const monthKey = toLocalMonthKey(todayKey);

    await this.ensureMonthlyFreezes(userId, monthKey);

    let cached = await this.cacheStore.get(userId);
    if (!cached) {
      const dbStreak = await this.prisma.streak.findUnique({ where: { userId } });
      cached = {
        currentStreak: dbStreak?.currentStreak ?? 0,
        longestStreak: dbStreak?.longestStreak ?? 0,
        lastQualifiedDateKey: dbStreak?.lastQualifiedDate
          ? dateOnlyToKey(dbStreak.lastQualifiedDate)
          : null,
        bonusAwardedAtStreak: dbStreak?.bonusAwardedAtStreak ?? 0,
        streakCycleNumber: dbStreak?.streakCycleNumber ?? 1,
        updatedAt: new Date().toISOString(),
      };
      await this.syncCache(userId, cached);
    }

    const monthFreezes = await this.prisma.freezeToken.findMany({
      where: { userId, monthKey },
      orderBy: { createdAt: "asc" },
    });

    const usedTokens = monthFreezes.filter((t) => t.usedAt !== null);
    const availableCount = monthFreezes.length - usedTokens.length;
    const frozenDatesThisMonth = usedTokens
      .map((t) => (t.usedForDate ? dateOnlyToKey(t.usedForDate) : null))
      .filter((k): k is string => k !== null);

    return {
      currentStreak: cached.currentStreak,
      longestStreak: cached.longestStreak,
      lastQualifiedDateKey: cached.lastQualifiedDateKey,
      bonusAwardedAtStreak: cached.bonusAwardedAtStreak,
      bonusClaimedThisCycle: cached.bonusAwardedAtStreak >= STREAK_BONUS_TARGET_DAYS,
      streakCycleNumber: cached.streakCycleNumber,
      freezesAvailableThisMonth: Math.max(0, availableCount),
      freezesUsedThisMonth: usedTokens.length,
      frozenDatesThisMonth,
      qualifiedToday: cached.lastQualifiedDateKey === todayKey,
      timezone,
    };
  }

  private async syncCache(userId: string, state: CachedStreakState): Promise<void> {
    try {
      await this.cacheStore.set(userId, state);
    } catch (error: unknown) {
      this.logger?.warn({ err: error, userId }, "Failed to update Redis streak cache");
    }
  }
}
