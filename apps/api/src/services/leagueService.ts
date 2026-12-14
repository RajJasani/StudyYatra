import { Prisma, type LeagueMovement, type PrismaClient } from "@prisma/client";
import {
  LEAGUE_BRACKET_TARGET_SIZE,
  LEAGUE_PROMOTE_COUNT,
  LEAGUE_RELEGATE_COUNT,
  MAX_RAILWAY_ZONE_TIER,
  MIN_RAILWAY_ZONE_TIER,
  RAILWAY_ZONES,
} from "@studyyatra/shared";
import type { FastifyBaseLogger } from "fastify";
import type { NotificationService } from "./notificationService.js";
import { addDaysToDateKey, toUtcDateOnly } from "./streakService.js";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface IstWeekWindow {
  weekStartKey: string;
  weekEndKey: string;
  weekStartDate: Date;
  weekEndDate: Date;
  weekStartUtc: Date;
  weekEndExclusiveUtc: Date;
}

export interface IstMonthWindow {
  monthKey: string;
  monthStartUtc: Date;
  monthEndExclusiveUtc: Date;
}

export function getIstWeekWindow(referenceDate = new Date()): IstWeekWindow {
  const istShifted = new Date(referenceDate.getTime() + IST_OFFSET_MS);
  const year = istShifted.getUTCFullYear();
  const month = istShifted.getUTCMonth();
  const day = istShifted.getUTCDate();
  const dow = istShifted.getUTCDay(); // 0=Sun..6=Sat
  const daysSinceMonday = (dow + 6) % 7;

  const mondayUtcRef = new Date(Date.UTC(year, month, day - daysSinceMonday, 0, 0, 0, 0));
  const weekStartKey = mondayUtcRef.toISOString().slice(0, 10);
  const weekEndKey = addDaysToDateKey(weekStartKey, 6);
  const weekStartUtc = new Date(mondayUtcRef.getTime() - IST_OFFSET_MS);
  const weekEndExclusiveUtc = new Date(weekStartUtc.getTime() + 7 * 86_400_000);

  return {
    weekStartKey,
    weekEndKey,
    weekStartDate: toUtcDateOnly(weekStartKey),
    weekEndDate: toUtcDateOnly(weekEndKey),
    weekStartUtc,
    weekEndExclusiveUtc,
  };
}

export function getIstMonthWindow(referenceDate = new Date()): IstMonthWindow {
  const istShifted = new Date(referenceDate.getTime() + IST_OFFSET_MS);
  const year = istShifted.getUTCFullYear();
  const month = istShifted.getUTCMonth();
  const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthStartUtc = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0) - IST_OFFSET_MS);
  const monthEndExclusiveUtc = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0) - IST_OFFSET_MS);

  return { monthKey, monthStartUtc, monthEndExclusiveUtc };
}

export function getZoneInfoForTier(tier: number): (typeof RAILWAY_ZONES)[number] {
  const clamped = Math.min(MAX_RAILWAY_ZONE_TIER, Math.max(MIN_RAILWAY_ZONE_TIER, tier));
  return RAILWAY_ZONES.find((z) => z.tier === clamped) ?? RAILWAY_ZONES[0];
}

interface PlacementCandidate {
  id: string;
  campusId: string | null;
  totalLifetimeXp: number;
  weeklyXp: number;
  tier: number;
}

interface PlannedBracket {
  tier: number;
  campusGroup: string | null;
  members: PlacementCandidate[];
}

function splitBalanced<T>(items: T[], targetSize: number): T[][] {
  if (items.length === 0) return [];
  const bracketCount = Math.max(1, Math.round(items.length / targetSize));
  const baseSize = Math.floor(items.length / bracketCount);
  const remainder = items.length % bracketCount;
  const result: T[][] = [];
  let cursor = 0;

  for (let i = 0; i < bracketCount; i += 1) {
    const size = baseSize + (i < remainder ? 1 : 0);
    result.push(items.slice(cursor, cursor + size));
    cursor += size;
  }
  return result;
}

/**
 * Groups students inside a zone tier into ~20-student brackets by similar XP level,
 * preserving same-campus grouping whenever campus cohort size is >= 15.
 */
export function partitionStudentsIntoBrackets(
  candidates: PlacementCandidate[],
  targetSize = LEAGUE_BRACKET_TARGET_SIZE,
): PlannedBracket[] {
  if (candidates.length === 0) return [];

  const byTier = new Map<number, PlacementCandidate[]>();
  for (const c of candidates) {
    const list = byTier.get(c.tier) ?? [];
    list.push(c);
    byTier.set(c.tier, list);
  }

  const brackets: PlannedBracket[] = [];

  for (const [tier, tierMembers] of Array.from(byTier.entries()).sort((a, b) => a[0] - b[0])) {
    const byCampus = new Map<string, PlacementCandidate[]>();
    for (const member of tierMembers) {
      const cKey = member.campusId ?? "UNASSIGNED";
      const list = byCampus.get(cKey) ?? [];
      list.push(member);
      byCampus.set(cKey, list);
    }

    const overflowPool: PlacementCandidate[] = [];

    for (const [campusId, campusMembers] of Array.from(byCampus.entries()).sort((a, b) =>
      a[0].localeCompare(b[0]),
    )) {
      if (campusId !== "UNASSIGNED" && campusMembers.length >= Math.floor(targetSize * 0.75)) {
        const sorted = [...campusMembers].sort(
          (a, b) => b.totalLifetimeXp - a.totalLifetimeXp || a.id.localeCompare(b.id),
        );
        for (const chunk of splitBalanced(sorted, targetSize)) {
          brackets.push({ tier, campusGroup: campusId, members: chunk });
        }
      } else {
        overflowPool.push(...campusMembers);
      }
    }

    if (overflowPool.length > 0) {
      const sortedPool = overflowPool.sort(
        (a, b) => b.totalLifetimeXp - a.totalLifetimeXp || a.id.localeCompare(b.id),
      );
      for (const chunk of splitBalanced(sortedPool, targetSize)) {
        brackets.push({ tier, campusGroup: "MULTI_CAMPUS", members: chunk });
      }
    }
  }

  return brackets;
}

export function computeBracketMovement(params: {
  rankIndexZeroBased: number;
  bracketSize: number;
  tier: number;
}): { movement: LeagueMovement; nextTier: number } {
  const { rankIndexZeroBased, bracketSize, tier } = params;
  const promoteSlots = Math.min(LEAGUE_PROMOTE_COUNT, bracketSize);

  if (rankIndexZeroBased < promoteSlots) {
    if (tier < MAX_RAILWAY_ZONE_TIER) {
      return { movement: "PROMOTED", nextTier: tier + 1 };
    }
    return { movement: "STAYED", nextTier: tier };
  }

  // Only relegate bottom 3 when bracket is large enough not to overlap promotion slots.
  const canRelegate = bracketSize >= LEAGUE_PROMOTE_COUNT + LEAGUE_RELEGATE_COUNT + 1;
  if (canRelegate && rankIndexZeroBased >= bracketSize - LEAGUE_RELEGATE_COUNT) {
    if (tier > MIN_RAILWAY_ZONE_TIER) {
      return { movement: "RELEGATED", nextTier: tier - 1 };
    }
    return { movement: "STAYED", nextTier: MIN_RAILWAY_ZONE_TIER };
  }

  return { movement: "STAYED", nextTier: tier };
}

export interface WeeklyRolloverSummary {
  processedLeagues: number;
  promotedCount: number;
  relegatedCount: number;
  stayedCount: number;
  createdBrackets: number;
  placedStudents: number;
}

export class LeagueService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly notificationService?: NotificationService,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  /**
   * Idempotent & resumable Monday 00:00 IST rollover job:
   * 1) Marks ranks and movements on any unprocessed completed league brackets (`processedAt === null`).
   * 2) Places any active non-opted-out students without a current-week LeagueMembership
   *    into ~20-student Railway Zone brackets matching their promoted/relegated/starter tier.
   */
  public async runWeeklyLeagueRollover(now = new Date()): Promise<WeeklyRolloverSummary> {
    const currentWeek = getIstWeekWindow(now);

    const unprocessedLeagues = await this.prisma.league.findMany({
      where: {
        weekEnd: { lt: currentWeek.weekStartDate },
        processedAt: null,
      },
      orderBy: [{ weekStart: "asc" }, { tier: "asc" }, { bracketNumber: "asc" }],
      include: {
        memberships: true,
      },
    });

    let processedLeagues = 0;
    let promotedCount = 0;
    let relegatedCount = 0;
    let stayedCount = 0;

    for (const league of unprocessedLeagues) {
      const result = await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.league.updateMany({
          where: { id: league.id, processedAt: null },
          data: { processedAt: now },
        });
        if (claimed.count !== 1) {
          return null;
        }

        const sorted = [...league.memberships].sort(
          (a, b) =>
            b.weeklyXp - a.weeklyXp ||
            a.startingTotalXp - b.startingTotalXp ||
            a.joinedAt.getTime() - b.joinedAt.getTime() ||
            a.userId.localeCompare(b.userId),
        );

        let localPromoted = 0;
        let localRelegated = 0;
        let localStayed = 0;
        const notificationsToSend: { userId: string; title: string; body: string }[] = [];

        for (let idx = 0; idx < sorted.length; idx += 1) {
          const membership = sorted[idx];
          if (!membership) continue;

          const { movement, nextTier } = computeBracketMovement({
            rankIndexZeroBased: idx,
            bracketSize: sorted.length,
            tier: league.tier,
          });

          await tx.leagueMembership.update({
            where: { id: membership.id },
            data: {
              rank: idx + 1,
              movement,
            },
          });

          if (movement === "PROMOTED") {
            localPromoted += 1;
            const zone = getZoneInfoForTier(nextTier);
            notificationsToSend.push({
              userId: membership.userId,
              title: `Promoted to ${zone.name}!`,
              body: `Top 5 finish (#${idx + 1} with ${membership.weeklyXp} km)! Your Express rolled up to Zone ${zone.tier}.`,
            });
          } else if (movement === "RELEGATED") {
            localRelegated += 1;
            const zone = getZoneInfoForTier(nextTier);
            notificationsToSend.push({
              userId: membership.userId,
              title: `New Week Zone: ${zone.name}`,
              body: `You're boarding ${zone.name} with fresh tracks ahead — steady stops put Top 5 promotion right within reach.`,
            });
          } else {
            localStayed += 1;
          }
        }

        return {
          localPromoted,
          localRelegated,
          localStayed,
          notificationsToSend,
        };
      });

      if (result) {
        processedLeagues += 1;
        promotedCount += result.localPromoted;
        relegatedCount += result.localRelegated;
        stayedCount += result.localStayed;

        if (this.notificationService) {
          for (const note of result.notificationsToSend) {
            await this.notificationService
              .dispatchNotification({
                userId: note.userId,
                type: "LEAGUE_ROLLOVER",
                title: note.title,
                body: note.body,
              })
              .catch((err: unknown) => {
                this.logger?.warn({ err, userId: note.userId }, "Failed league rollover alert");
              });
          }
        }
      }
    }

    const placement = await this.createCurrentWeekBrackets(currentWeek, now);

    return {
      processedLeagues,
      promotedCount,
      relegatedCount,
      stayedCount,
      createdBrackets: placement.createdBrackets,
      placedStudents: placement.placedStudents,
    };
  }

  private async createCurrentWeekBrackets(
    week: IstWeekWindow,
    now: Date,
  ): Promise<{ createdBrackets: number; placedStudents: number }> {
    const [
      eligibleStudents,
      existingCurrentMemberships,
      existingCurrentLeagues,
      lifetimeXpRows,
      weeklyXpRows,
    ] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          role: "STUDENT",
          onboardingCompleted: true,
          optOutLeaderboard: false,
        },
        select: { id: true, campusId: true },
      }),
      this.prisma.leagueMembership.findMany({
        where: { league: { weekStart: week.weekStartDate } },
        select: { userId: true },
      }),
      this.prisma.league.findMany({
        where: { weekStart: week.weekStartDate },
        select: { tier: true, bracketNumber: true },
      }),
      this.prisma.xpEvent.groupBy({
        by: ["userId"],
        where: { status: "ACTIVE" },
        _sum: { amount: true },
      }),
      this.prisma.xpEvent.groupBy({
        by: ["userId"],
        where: {
          status: "ACTIVE",
          createdAt: { gte: week.weekStartUtc, lt: week.weekEndExclusiveUtc },
        },
        _sum: { amount: true },
      }),
    ]);

    const alreadyPlaced = new Set(existingCurrentMemberships.map((m) => m.userId));
    const unplaced = eligibleStudents.filter((s) => !alreadyPlaced.has(s.id));
    if (unplaced.length === 0) {
      return { createdBrackets: 0, placedStudents: 0 };
    }

    const lifetimeMap = new Map(lifetimeXpRows.map((r) => [r.userId, r._sum.amount ?? 0]));
    const weeklyMap = new Map(weeklyXpRows.map((r) => [r.userId, r._sum.amount ?? 0]));

    const unplacedIds = unplaced.map((u) => u.id);
    const pastMemberships = await this.prisma.leagueMembership.findMany({
      where: {
        userId: { in: unplacedIds },
        league: { weekStart: { lt: week.weekStartDate } },
      },
      orderBy: [{ league: { weekStart: "desc" } }, { joinedAt: "desc" }],
      include: {
        league: { select: { tier: true, weekStart: true } },
      },
    });

    const latestTierByUser = new Map<string, number>();
    for (const pm of pastMemberships) {
      if (latestTierByUser.has(pm.userId)) continue;
      let targetTier = pm.league.tier;
      if (pm.movement === "PROMOTED") {
        targetTier = Math.min(MAX_RAILWAY_ZONE_TIER, pm.league.tier + 1);
      } else if (pm.movement === "RELEGATED") {
        targetTier = Math.max(MIN_RAILWAY_ZONE_TIER, pm.league.tier - 1);
      }
      latestTierByUser.set(pm.userId, targetTier);
    }

    const candidates: PlacementCandidate[] = unplaced.map((s) => ({
      id: s.id,
      campusId: s.campusId,
      totalLifetimeXp: lifetimeMap.get(s.id) ?? 0,
      weeklyXp: weeklyMap.get(s.id) ?? 0,
      tier: latestTierByUser.get(s.id) ?? MIN_RAILWAY_ZONE_TIER,
    }));

    const planned = partitionStudentsIntoBrackets(candidates, LEAGUE_BRACKET_TARGET_SIZE);
    const maxBracketByTier = new Map<number, number>();
    for (const l of existingCurrentLeagues) {
      maxBracketByTier.set(l.tier, Math.max(maxBracketByTier.get(l.tier) ?? 0, l.bracketNumber));
    }

    let createdBrackets = 0;
    let placedStudents = 0;

    for (const bracket of planned) {
      const nextBracketNum = (maxBracketByTier.get(bracket.tier) ?? 0) + 1;
      maxBracketByTier.set(bracket.tier, nextBracketNum);
      const zone = getZoneInfoForTier(bracket.tier);

      try {
        await this.prisma.$transaction(async (tx) => {
          const createdLeague = await tx.league.create({
            data: {
              weekStart: week.weekStartDate,
              weekEnd: week.weekEndDate,
              tier: bracket.tier,
              zoneName: zone.name,
              bracketNumber: nextBracketNum,
              ...(bracket.campusGroup !== null ? { campusGroup: bracket.campusGroup } : {}),
            },
          });

          await tx.leagueMembership.createMany({
            data: bracket.members.map((m) => ({
              leagueId: createdLeague.id,
              userId: m.id,
              weeklyXp: m.weeklyXp,
              startingTotalXp: m.totalLifetimeXp,
              joinedAt: now,
            })),
            skipDuplicates: true,
          });
        });

        createdBrackets += 1;
        placedStudents += bracket.members.length;
      } catch (error: unknown) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          continue;
        }
        throw error;
      }
    }

    return { createdBrackets, placedStudents };
  }

  /**
   * Places a newcomer or late starter into an open starter-zone (Tier 1) bracket
   * for the active IST week. Returns null if the user opted out or is not a student.
   */
  public async ensureStudentInCurrentLeague(userId: string, now = new Date()) {
    const week = getIstWeekWindow(now);

    const existing = await this.prisma.leagueMembership.findFirst({
      where: {
        userId,
        league: { weekStart: week.weekStartDate },
      },
      include: { league: true },
    });
    if (existing) {
      return existing;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, campusId: true, optOutLeaderboard: true },
    });
    if (!user || user.role !== "STUDENT" || user.optOutLeaderboard) {
      return null;
    }

    const [lifetimeAgg, weeklyAgg, tier1Brackets] = await Promise.all([
      this.prisma.xpEvent.aggregate({
        where: { userId, status: "ACTIVE" },
        _sum: { amount: true },
      }),
      this.prisma.xpEvent.aggregate({
        where: {
          userId,
          status: "ACTIVE",
          createdAt: { gte: week.weekStartUtc, lt: week.weekEndExclusiveUtc },
        },
        _sum: { amount: true },
      }),
      this.prisma.league.findMany({
        where: { weekStart: week.weekStartDate, tier: MIN_RAILWAY_ZONE_TIER },
        include: { _count: { select: { memberships: true } } },
        orderBy: { bracketNumber: "asc" },
      }),
    ]);

    const weeklyXp = weeklyAgg._sum.amount ?? 0;
    const totalXp = lifetimeAgg._sum.amount ?? 0;

    // Prefer an open Tier 1 bracket on the same campus (< 24 students), else any open Tier 1 bracket.
    const openSameCampus = tier1Brackets.find(
      (b) => b.campusGroup === user.campusId && b._count.memberships < 24,
    );
    const openAny = tier1Brackets.find((b) => b._count.memberships < 24);
    let targetLeagueId = openSameCampus?.id ?? openAny?.id;

    if (!targetLeagueId) {
      const nextBracketNumber =
        tier1Brackets.reduce((max, b) => Math.max(max, b.bracketNumber), 0) + 1;
      const starterZone = getZoneInfoForTier(MIN_RAILWAY_ZONE_TIER);
      const created = await this.prisma.league.create({
        data: {
          weekStart: week.weekStartDate,
          weekEnd: week.weekEndDate,
          tier: MIN_RAILWAY_ZONE_TIER,
          zoneName: starterZone.name,
          bracketNumber: nextBracketNumber,
          campusGroup: user.campusId ?? "MULTI_CAMPUS",
        },
      });
      targetLeagueId = created.id;
    }

    try {
      return await this.prisma.leagueMembership.create({
        data: {
          leagueId: targetLeagueId,
          userId,
          weeklyXp,
          startingTotalXp: totalXp,
          joinedAt: now,
        },
        include: { league: true },
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return this.prisma.leagueMembership.findFirst({
          where: { userId, league: { weekStart: week.weekStartDate } },
          include: { league: true },
        });
      }
      throw error;
    }
  }
}
