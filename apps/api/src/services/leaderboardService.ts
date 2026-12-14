import type { PrismaClient } from "@prisma/client";
import {
  LEAGUE_PROMOTE_COUNT,
  LEAGUE_RELEGATE_COUNT,
  type LeaderboardEntryView,
  type LeaderboardScope,
  type LeaderboardWindow,
  type PersonalBestBoardView,
} from "@studyyatra/shared";
import type { FastifyBaseLogger } from "fastify";
import type { Redis } from "ioredis";
import { sha256Hex } from "../lib/crypto.js";
import {
  getIstMonthWindow,
  getIstWeekWindow,
  getZoneInfoForTier,
  type LeagueService,
} from "./leagueService.js";
import { addDaysToDateKey } from "./streakService.js";

export interface SortedSetEntry {
  member: string;
  score: number;
}

export interface LeaderboardRedisStore {
  zadd(key: string, entries: readonly SortedSetEntry[]): Promise<void>;
  zincrby(key: string, increment: number, member: string): Promise<void>;
  zrem(key: string, member: string): Promise<void>;
  zrevrangeWithScores(key: string, start: number, stop: number): Promise<SortedSetEntry[]>;
  zcard(key: string): Promise<number>;
  expire(key: string, ttlSeconds: number): Promise<void>;
}

export class RedisSortedSetStore implements LeaderboardRedisStore {
  constructor(private readonly redis: Redis) {}

  public async zadd(key: string, entries: readonly SortedSetEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const args: (string | number)[] = [];
    for (const entry of entries) {
      args.push(entry.score, entry.member);
    }
    await this.redis.zadd(key, ...args);
  }

  public async zincrby(key: string, increment: number, member: string): Promise<void> {
    await this.redis.zincrby(key, increment, member);
  }

  public async zrem(key: string, member: string): Promise<void> {
    await this.redis.zrem(key, member);
  }

  public async zrevrangeWithScores(
    key: string,
    start: number,
    stop: number,
  ): Promise<SortedSetEntry[]> {
    const raw = await this.redis.zrevrange(key, start, stop, "WITHSCORES");
    const out: SortedSetEntry[] = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const member = raw[i];
      const scoreRaw = raw[i + 1];
      if (member !== undefined && scoreRaw !== undefined) {
        out.push({ member, score: Number(scoreRaw) || 0 });
      }
    }
    return out;
  }

  public async zcard(key: string): Promise<number> {
    return this.redis.zcard(key);
  }

  public async expire(key: string, ttlSeconds: number): Promise<void> {
    await this.redis.expire(key, ttlSeconds);
  }
}

export function sanitizeUserIdentity(params: {
  user: { id: string; name: string; displayAlias: string; isAnonymous: boolean };
  viewerUserId: string | null;
  auditMode: boolean;
}): {
  displayName: string;
  avatarVariant: "generic-ticket" | "train-pass";
  subjectKey: string;
  isCurrentUser: boolean;
} {
  const { user, viewerUserId, auditMode } = params;
  const isCurrentUser = viewerUserId !== null && viewerUserId === user.id;

  if (auditMode) {
    return {
      displayName: user.name,
      avatarVariant: user.isAnonymous ? "generic-ticket" : "train-pass",
      subjectKey: user.id,
      isCurrentUser,
    };
  }

  if (user.isAnonymous && !isCurrentUser) {
    return {
      displayName: user.displayAlias,
      avatarVariant: "generic-ticket",
      subjectKey: `anon-${sha256Hex(user.id).slice(0, 12)}`,
      isCurrentUser: false,
    };
  }

  return {
    displayName: user.isAnonymous ? `${user.displayAlias} (${user.name})` : user.name,
    avatarVariant: user.isAnonymous ? "generic-ticket" : "train-pass",
    subjectKey: user.isAnonymous ? `anon-${sha256Hex(user.id).slice(0, 12)}` : user.id,
    isCurrentUser,
  };
}

function getWindowBounds(windowType: LeaderboardWindow, now = new Date()) {
  if (windowType === "weekly") {
    const current = getIstWeekWindow(now);
    const prevRef = new Date(current.weekStartUtc.getTime() - 1000);
    const previous = getIstWeekWindow(prevRef);
    return {
      periodKey: current.weekStartKey,
      startUtc: current.weekStartUtc,
      endExclusiveUtc: current.weekEndExclusiveUtc,
      prevStartUtc: previous.weekStartUtc,
      prevEndExclusiveUtc: previous.weekEndExclusiveUtc,
      resetLabel: `Weekly • Resets Monday 00:00 IST (${addDaysToDateKey(current.weekEndKey, 1)})`,
    };
  }

  const current = getIstMonthWindow(now);
  const prevRef = new Date(current.monthStartUtc.getTime() - 1000);
  const previous = getIstMonthWindow(prevRef);
  return {
    periodKey: current.monthKey,
    startUtc: current.monthStartUtc,
    endExclusiveUtc: current.monthEndExclusiveUtc,
    prevStartUtc: previous.monthStartUtc,
    prevEndExclusiveUtc: previous.monthEndExclusiveUtc,
    resetLabel: `Monthly • ${current.monthKey} (IST)`,
  };
}

export interface LeaderboardResponsePayload {
  scope: LeaderboardScope;
  window: LeaderboardWindow;
  periodKey: string;
  resetLabel: string;
  leagueInfo: {
    id: string;
    tier: number;
    zoneName: string;
    bracketNumber: number;
    memberCount: number;
  } | null;
  entries: LeaderboardEntryView[];
  viewerSummary: {
    optOutLeaderboard: boolean;
    isAnonymous: boolean;
    rank: number | null;
    score: number;
    progressDeltaKm: number;
    climbingNote: string;
  } | null;
  personalBest: PersonalBestBoardView | null;
}

function escapeCsvCell(value: string | number | null): string {
  const str = value === null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function escapePdfText(text: string): string {
  return text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
}

/**
 * Generates a valid PDF-1.4 document with sanitized leaderboard rows (pure TypeScript, no external binaries).
 */
export function buildLeaderboardPdfBuffer(params: {
  title: string;
  subtitle: string;
  rows: LeaderboardEntryView[];
}): Buffer {
  const lines: string[] = [
    params.title,
    params.subtitle,
    "Rank | Passenger | Campus | Distance (km) | Week Delta | Track",
    "-".repeat(78),
  ];

  for (const row of params.rows.slice(0, 42)) {
    const line = `#${String(row.rank).padStart(2, " ")} | ${row.displayName.slice(0, 26).padEnd(26, " ")} | ${(row.campusCode ?? "-").padEnd(8, " ")} | ${String(row.score).padStart(5, " ")} km | +${String(row.progressDeltaKm).padStart(4, " ")} | ${row.trackLabel}`;
    lines.push(line);
  }

  const streamOps = [
    "BT",
    "/F1 9.5 Tf",
    "36 760 Td",
    "14 TL",
    ...lines.map((line, i) => `${i === 0 ? "" : "T* "}(${escapePdfText(line)}) Tj`),
    "ET",
  ].join("\n");

  const streamLength = Buffer.byteLength(streamOps, "utf8");
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${streamLength} >>\nstream\n${streamOps}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n",
  ];

  let body = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, "utf8"));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, "utf8");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    body += `${String(offsets[i] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(body, "utf8");
}

export class LeaderboardService {
  private static readonly BOARD_TTL_SECONDS = 60 * 60 * 24 * 35;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly sortedSetStore: LeaderboardRedisStore,
    private readonly leagueService: LeagueService,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  public async onXpAwarded(params: {
    userId: string;
    amount: number;
    occurredAt: Date;
  }): Promise<{ dirtyRooms: string[] }> {
    const user = await this.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true, role: true, campusId: true, sectionId: true, optOutLeaderboard: true },
    });

    if (!user || user.role !== "STUDENT" || user.optOutLeaderboard) {
      return { dirtyRooms: [] };
    }

    const membership = await this.leagueService.ensureStudentInCurrentLeague(
      params.userId,
      params.occurredAt,
    );

    const dirtyRooms: string[] = [];
    if (membership) {
      await this.prisma.leagueMembership.update({
        where: { id: membership.id },
        data: { weeklyXp: { increment: params.amount } },
      });
      const leagueKey = `sy:zset:league:${membership.leagueId}`;
      if ((await this.sortedSetStore.zcard(leagueKey)) > 0) {
        await this.sortedSetStore.zincrby(leagueKey, params.amount, params.userId);
      }
      dirtyRooms.push(`lb:league:${membership.leagueId}`);
    }

    const weekBounds = getWindowBounds("weekly", params.occurredAt);
    const monthBounds = getWindowBounds("monthly", params.occurredAt);

    const targets: { key: string; room: string }[] = [
      { key: `sy:zset:all:weekly:${weekBounds.periodKey}`, room: "lb:all_campus:weekly" },
      { key: `sy:zset:all:monthly:${monthBounds.periodKey}`, room: "lb:all_campus:monthly" },
      { key: `sy:zset:improved:weekly:${weekBounds.periodKey}`, room: "lb:most_improved:weekly" },
      {
        key: `sy:zset:improved:monthly:${monthBounds.periodKey}`,
        room: "lb:most_improved:monthly",
      },
    ];
    if (user.campusId) {
      targets.push(
        {
          key: `sy:zset:campus:${user.campusId}:weekly:${weekBounds.periodKey}`,
          room: `lb:campus:${user.campusId}:weekly`,
        },
        {
          key: `sy:zset:campus:${user.campusId}:monthly:${monthBounds.periodKey}`,
          room: `lb:campus:${user.campusId}:monthly`,
        },
      );
    }
    if (user.sectionId) {
      targets.push(
        {
          key: `sy:zset:batch:${user.sectionId}:weekly:${weekBounds.periodKey}`,
          room: `lb:batch:${user.sectionId}:weekly`,
        },
        {
          key: `sy:zset:batch:${user.sectionId}:monthly:${monthBounds.periodKey}`,
          room: `lb:batch:${user.sectionId}:monthly`,
        },
      );
    }

    for (const t of targets) {
      if ((await this.sortedSetStore.zcard(t.key)) > 0) {
        await this.sortedSetStore.zincrby(t.key, params.amount, params.userId);
      }
      dirtyRooms.push(t.room);
    }

    return { dirtyRooms };
  }

  public async removeOptedOutStudent(userId: string, now = new Date()): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { campusId: true, sectionId: true },
    });
    const week = getWindowBounds("weekly", now);
    const month = getWindowBounds("monthly", now);

    const keys = [
      `sy:zset:all:weekly:${week.periodKey}`,
      `sy:zset:all:monthly:${month.periodKey}`,
      `sy:zset:improved:weekly:${week.periodKey}`,
      `sy:zset:improved:monthly:${month.periodKey}`,
    ];
    if (user?.campusId) {
      keys.push(
        `sy:zset:campus:${user.campusId}:weekly:${week.periodKey}`,
        `sy:zset:campus:${user.campusId}:monthly:${month.periodKey}`,
      );
    }
    if (user?.sectionId) {
      keys.push(
        `sy:zset:batch:${user.sectionId}:weekly:${week.periodKey}`,
        `sy:zset:batch:${user.sectionId}:monthly:${month.periodKey}`,
      );
    }

    for (const k of keys) {
      await this.sortedSetStore.zrem(k, userId);
    }
  }

  public async getPersonalBestBoard(
    userId: string,
    now = new Date(),
  ): Promise<PersonalBestBoardView> {
    const week = getWindowBounds("weekly", now);
    const month = getWindowBounds("monthly", now);

    const [events, streak, user] = await Promise.all([
      this.prisma.xpEvent.findMany({
        where: { userId, status: "ACTIVE" },
        select: { amount: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.streak.findUnique({ where: { userId } }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { optOutLeaderboard: true },
      }),
    ]);

    let lifetimeKm = 0;
    let currentWeekKm = 0;
    let previousWeekKm = 0;
    let currentMonthKm = 0;

    const byWeek = new Map<string, number>();
    const byMonth = new Map<string, number>();
    const byDay = new Map<string, number>();

    for (const e of events) {
      lifetimeKm += e.amount;
      if (e.createdAt >= week.startUtc && e.createdAt < week.endExclusiveUtc) {
        currentWeekKm += e.amount;
      } else if (e.createdAt >= week.prevStartUtc && e.createdAt < week.prevEndExclusiveUtc) {
        previousWeekKm += e.amount;
      }
      if (e.createdAt >= month.startUtc && e.createdAt < month.endExclusiveUtc) {
        currentMonthKm += e.amount;
      }
      const wk = getIstWeekWindow(e.createdAt).weekStartKey;
      const mk = getIstMonthWindow(e.createdAt).monthKey;
      const dk = e.createdAt.toISOString().slice(0, 10);
      byWeek.set(wk, (byWeek.get(wk) ?? 0) + e.amount);
      byMonth.set(mk, (byMonth.get(mk) ?? 0) + e.amount);
      byDay.set(dk, (byDay.get(dk) ?? 0) + e.amount);
    }

    const bestWeekKm = Math.max(currentWeekKm, ...Array.from(byWeek.values()), 0);
    const bestMonthKm = Math.max(currentMonthKm, ...Array.from(byMonth.values()), 0);
    const bestSingleDayKm = Math.max(...Array.from(byDay.values()), 0);
    const weeklyDeltaKm = currentWeekKm - previousWeekKm;

    const encouragementNote =
      weeklyDeltaKm > 0
        ? `Climbing strong! You added +${weeklyDeltaKm} more km than last week.`
        : currentWeekKm > 0
          ? `${currentWeekKm} km clocked this week — every daily quiz or problem sets a new personal best.`
          : "Your locomotive is fueled! One quick quiz starts this week's odometer.";

    return {
      currentWeekKm,
      previousWeekKm,
      weeklyDeltaKm,
      currentMonthKm,
      bestWeekKm,
      bestMonthKm,
      bestSingleDayKm,
      longestStreakDays: streak?.longestStreak ?? 0,
      currentStreakDays: streak?.currentStreak ?? 0,
      lifetimeKm,
      optOutLeaderboard: user?.optOutLeaderboard ?? false,
      encouragementNote,
    };
  }

  public async getLeaderboard(params: {
    viewerUserId: string | null;
    scope: LeaderboardScope;
    window: LeaderboardWindow;
    limit?: number;
    auditMode?: boolean;
    now?: Date;
  }): Promise<LeaderboardResponsePayload> {
    const now = params.now ?? new Date();
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
    const auditMode = params.auditMode ?? false;
    const windowBounds = getWindowBounds(params.window, now);

    const viewer = params.viewerUserId
      ? await this.prisma.user.findUnique({
          where: { id: params.viewerUserId },
          select: {
            id: true,
            campusId: true,
            sectionId: true,
            isAnonymous: true,
            optOutLeaderboard: true,
          },
        })
      : null;

    if (params.scope === "personal_best") {
      const personalBest = params.viewerUserId
        ? await this.getPersonalBestBoard(params.viewerUserId, now)
        : null;
      return {
        scope: "personal_best",
        window: params.window,
        periodKey: windowBounds.periodKey,
        resetLabel: windowBounds.resetLabel,
        leagueInfo: null,
        entries: [],
        viewerSummary: personalBest
          ? {
              optOutLeaderboard: personalBest.optOutLeaderboard,
              isAnonymous: viewer?.isAnonymous ?? false,
              rank: 1,
              score: personalBest.currentWeekKm,
              progressDeltaKm: Math.max(0, personalBest.weeklyDeltaKm),
              climbingNote: personalBest.encouragementNote,
            }
          : null,
        personalBest,
      };
    }

    if (params.scope === "league") {
      return this.getLeagueBoard({
        viewer,
        viewerUserId: params.viewerUserId,
        limit,
        auditMode,
        now,
      });
    }

    const sortedKey = this.resolveRedisBoardKey(
      params.scope,
      params.window,
      windowBounds.periodKey,
      viewer,
    );
    if (!sortedKey) {
      return {
        scope: params.scope,
        window: params.window,
        periodKey: windowBounds.periodKey,
        resetLabel: windowBounds.resetLabel,
        leagueInfo: null,
        entries: [],
        viewerSummary: viewer
          ? {
              optOutLeaderboard: viewer.optOutLeaderboard,
              isAnonymous: viewer.isAnonymous,
              rank: null,
              score: 0,
              progressDeltaKm: 0,
              climbingNote: "Complete onboarding to join a campus or batch route board.",
            }
          : null,
        personalBest: null,
      };
    }

    if ((await this.sortedSetStore.zcard(sortedKey)) === 0) {
      await this.rebuildWindowSortedSet({
        sortedKey,
        scope: params.scope,
        windowBounds,
        campusId: viewer?.campusId ?? null,
        sectionId: viewer?.sectionId ?? null,
      });
    }

    const topSorted = await this.sortedSetStore.zrevrangeWithScores(sortedKey, 0, limit - 1);
    const entries = await this.hydrateEntries({
      sorted: topSorted,
      viewerUserId: params.viewerUserId,
      auditMode,
      isLeagueBoard: false,
      windowBounds,
    });

    const viewerRow = entries.find((e) => e.isCurrentUser) ?? null;

    return {
      scope: params.scope,
      window: params.window,
      periodKey: windowBounds.periodKey,
      resetLabel: windowBounds.resetLabel,
      leagueInfo: null,
      entries,
      viewerSummary: viewer
        ? {
            optOutLeaderboard: viewer.optOutLeaderboard,
            isAnonymous: viewer.isAnonymous,
            rank: viewerRow?.rank ?? null,
            score: viewerRow?.score ?? 0,
            progressDeltaKm: viewerRow?.progressDeltaKm ?? 0,
            climbingNote: viewer.optOutLeaderboard
              ? "Public leaderboard opt-out active — your XP, streaks, badges, and Personal Bests continue uninterrupted."
              : "Climbing every day keeps your express moving up the route.",
          }
        : null,
      personalBest: null,
    };
  }

  private async getLeagueBoard(params: {
    viewer: {
      id: string;
      campusId: string | null;
      isAnonymous: boolean;
      optOutLeaderboard: boolean;
    } | null;
    viewerUserId: string | null;
    limit: number;
    auditMode: boolean;
    now: Date;
  }): Promise<LeaderboardResponsePayload> {
    const week = getIstWeekWindow(params.now);
    const membership =
      params.viewerUserId && !params.viewer?.optOutLeaderboard
        ? await this.leagueService.ensureStudentInCurrentLeague(params.viewerUserId, params.now)
        : null;

    let targetLeague = membership?.league ?? null;
    if (!targetLeague) {
      targetLeague = await this.prisma.league.findFirst({
        where: { weekStart: week.weekStartDate },
        orderBy: [{ tier: "asc" }, { bracketNumber: "asc" }],
      });
    }

    if (!targetLeague) {
      return {
        scope: "league",
        window: "weekly",
        periodKey: week.weekStartKey,
        resetLabel: `Weekly • Resets Monday 00:00 IST`,
        leagueInfo: null,
        entries: [],
        viewerSummary: params.viewer
          ? {
              optOutLeaderboard: params.viewer.optOutLeaderboard,
              isAnonymous: params.viewer.isAnonymous,
              rank: null,
              score: 0,
              progressDeltaKm: 0,
              climbingNote: "Opt-out active — private Personal Bests and all badges remain active.",
            }
          : null,
        personalBest: null,
      };
    }

    const sortedKey = `sy:zset:league:${targetLeague.id}`;
    const leagueMembers = await this.prisma.leagueMembership.findMany({
      where: {
        leagueId: targetLeague.id,
        user: { optOutLeaderboard: false },
      },
      orderBy: [{ weeklyXp: "desc" }, { joinedAt: "asc" }],
    });

    if ((await this.sortedSetStore.zcard(sortedKey)) === 0 && leagueMembers.length > 0) {
      await this.sortedSetStore.zadd(
        sortedKey,
        leagueMembers.map((m) => ({ member: m.userId, score: m.weeklyXp })),
      );
      await this.sortedSetStore.expire(sortedKey, LeaderboardService.BOARD_TTL_SECONDS);
    }

    const topSorted = await this.sortedSetStore.zrevrangeWithScores(sortedKey, 0, params.limit - 1);
    const membershipByUser = new Map(leagueMembers.map((m) => [m.userId, m]));
    const windowBounds = getWindowBounds("weekly", params.now);

    const entries = await this.hydrateEntries({
      sorted: topSorted,
      viewerUserId: params.viewerUserId,
      auditMode: params.auditMode,
      isLeagueBoard: true,
      leagueTier: targetLeague.tier,
      membershipByUser,
      windowBounds,
    });

    const viewerRow = entries.find((e) => e.isCurrentUser) ?? null;
    const zoneInfo = getZoneInfoForTier(targetLeague.tier);

    return {
      scope: "league",
      window: "weekly",
      periodKey: week.weekStartKey,
      resetLabel: `Weekly • ${zoneInfo.name} • Resets Monday 00:00 IST`,
      leagueInfo: {
        id: targetLeague.id,
        tier: targetLeague.tier,
        zoneName: zoneInfo.name,
        bracketNumber: targetLeague.bracketNumber,
        memberCount: leagueMembers.length,
      },
      entries,
      viewerSummary: params.viewer
        ? {
            optOutLeaderboard: params.viewer.optOutLeaderboard,
            isAnonymous: params.viewer.isAnonymous,
            rank: viewerRow?.rank ?? null,
            score: viewerRow?.score ?? 0,
            progressDeltaKm: viewerRow?.progressDeltaKm ?? 0,
            climbingNote: params.viewer.optOutLeaderboard
              ? "Public leaderboard opt-out active — you still earn full XP, streaks, quizzes, and badges."
              : viewerRow && viewerRow.rank <= LEAGUE_PROMOTE_COUNT
                ? `Promotion Track! Hold Top 5 to board Zone ${Math.min(6, targetLeague.tier + 1)} on Monday.`
                : `Climbing Track — ${viewerRow?.progressDeltaKm ?? 0} km logged this week toward the Top 5!`,
          }
        : null,
      personalBest: null,
    };
  }

  private resolveRedisBoardKey(
    scope: LeaderboardScope,
    window: LeaderboardWindow,
    periodKey: string,
    viewer: { campusId: string | null; sectionId: string | null } | null,
  ): string | null {
    switch (scope) {
      case "batch":
        return viewer?.sectionId
          ? `sy:zset:batch:${viewer.sectionId}:${window}:${periodKey}`
          : null;
      case "campus":
        return viewer?.campusId ? `sy:zset:campus:${viewer.campusId}:${window}:${periodKey}` : null;
      case "all_campus":
        return `sy:zset:all:${window}:${periodKey}`;
      case "most_improved":
        return `sy:zset:improved:${window}:${periodKey}`;
      default:
        return null;
    }
  }

  private async rebuildWindowSortedSet(params: {
    sortedKey: string;
    scope: LeaderboardScope;
    windowBounds: ReturnType<typeof getWindowBounds>;
    campusId: string | null;
    sectionId: string | null;
  }): Promise<void> {
    const userFilter: Record<string, unknown> = {
      role: "STUDENT",
      optOutLeaderboard: false,
    };
    if (params.scope === "batch" && params.sectionId) {
      userFilter["sectionId"] = params.sectionId;
    } else if (params.scope === "campus" && params.campusId) {
      userFilter["campusId"] = params.campusId;
    }

    const students = await this.prisma.user.findMany({
      where: userFilter,
      select: { id: true },
    });
    if (students.length === 0) return;

    const studentIds = students.map((s) => s.id);
    const [currentRows, prevRows] = await Promise.all([
      this.prisma.xpEvent.groupBy({
        by: ["userId"],
        where: {
          userId: { in: studentIds },
          status: "ACTIVE",
          createdAt: {
            gte: params.windowBounds.startUtc,
            lt: params.windowBounds.endExclusiveUtc,
          },
        },
        _sum: { amount: true },
      }),
      params.scope === "most_improved"
        ? this.prisma.xpEvent.groupBy({
            by: ["userId"],
            where: {
              userId: { in: studentIds },
              status: "ACTIVE",
              createdAt: {
                gte: params.windowBounds.prevStartUtc,
                lt: params.windowBounds.prevEndExclusiveUtc,
              },
            },
            _sum: { amount: true },
          })
        : Promise.resolve([]),
    ]);

    const currentMap = new Map(currentRows.map((r) => [r.userId, r._sum.amount ?? 0]));
    const prevMap = new Map(prevRows.map((r) => [r.userId, r._sum.amount ?? 0]));

    const entries: SortedSetEntry[] = studentIds.map((id) => {
      const curr = currentMap.get(id) ?? 0;
      const prev = prevMap.get(id) ?? 0;
      const score = params.scope === "most_improved" ? Math.max(0, curr - prev) : curr;
      return { member: id, score };
    });

    await this.sortedSetStore.zadd(params.sortedKey, entries);
    await this.sortedSetStore.expire(params.sortedKey, LeaderboardService.BOARD_TTL_SECONDS);
  }

  private async hydrateEntries(params: {
    sorted: SortedSetEntry[];
    viewerUserId: string | null;
    auditMode: boolean;
    isLeagueBoard: boolean;
    leagueTier?: number;
    membershipByUser?: Map<string, { movement: "PROMOTED" | "STAYED" | "RELEGATED" | null }>;
    windowBounds: ReturnType<typeof getWindowBounds>;
  }): Promise<LeaderboardEntryView[]> {
    if (params.sorted.length === 0) return [];
    const userIds = params.sorted.map((s) => s.member);

    const [users, windowXpRows] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          id: { in: userIds },
          optOutLeaderboard: false,
        },
        select: {
          id: true,
          name: true,
          displayAlias: true,
          isAnonymous: true,
          campus: { select: { code: true } },
        },
      }),
      this.prisma.xpEvent.groupBy({
        by: ["userId"],
        where: {
          userId: { in: userIds },
          status: "ACTIVE",
          createdAt: {
            gte: params.windowBounds.startUtc,
            lt: params.windowBounds.endExclusiveUtc,
          },
        },
        _sum: { amount: true },
      }),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const deltaMap = new Map(windowXpRows.map((r) => [r.userId, r._sum.amount ?? 0]));
    const total = params.sorted.filter((s) => userMap.has(s.member)).length;
    const zoneInfo = params.leagueTier !== undefined ? getZoneInfoForTier(params.leagueTier) : null;

    const entries: LeaderboardEntryView[] = [];
    let rank = 1;

    for (const item of params.sorted) {
      const user = userMap.get(item.member);
      if (!user) continue;

      const identity = sanitizeUserIdentity({
        user,
        viewerUserId: params.viewerUserId,
        auditMode: params.auditMode,
      });

      let trackLabel: LeaderboardEntryView["trackLabel"] = "STEADY_CRUISE";
      if (params.isLeagueBoard && rank <= LEAGUE_PROMOTE_COUNT) {
        trackLabel = "PROMOTION_ZONE";
      } else if (total >= 8 && rank > total - LEAGUE_RELEGATE_COUNT) {
        trackLabel = "CLIMBING_TRACK";
      } else if (!params.isLeagueBoard && total >= 4 && rank > Math.ceil(total * 0.75)) {
        trackLabel = "CLIMBING_TRACK";
      }

      const membership = params.membershipByUser?.get(user.id);

      entries.push({
        rank,
        subjectKey: identity.subjectKey,
        displayName: identity.displayName,
        avatarVariant: identity.avatarVariant,
        isAnonymous: user.isAnonymous,
        isCurrentUser: identity.isCurrentUser,
        score: item.score,
        progressDeltaKm: deltaMap.get(user.id) ?? item.score,
        zoneTier: params.leagueTier ?? null,
        zoneName: zoneInfo?.name ?? null,
        campusCode: user.campus?.code ?? null,
        trackLabel,
        movement: membership?.movement ?? null,
      });
      rank += 1;
    }

    return entries;
  }

  public async exportLeaderboard(params: {
    actorUserId: string;
    scope: LeaderboardScope;
    window: LeaderboardWindow;
    format: "csv" | "pdf";
    auditMode: boolean;
    now?: Date;
  }): Promise<{ contentType: string; filename: string; body: string | Buffer }> {
    // Public/student exports pass viewerUserId = null so even one's own exported shared sheet
    // protects anonymous identities (unless an authorized faculty explicitly runs auditMode).
    const board = await this.getLeaderboard({
      viewerUserId: params.auditMode ? params.actorUserId : null,
      scope: params.scope,
      window: params.window,
      limit: 100,
      auditMode: params.auditMode,
      ...(params.now ? { now: params.now } : {}),
    });

    if (params.auditMode) {
      await this.prisma.auditLog.create({
        data: {
          actorId: params.actorUserId,
          action: "LEADERBOARD_AUDIT_EXPORT",
          entityType: "Leaderboard",
          entityId: `${params.scope}:${params.window}`,
          metadata: { format: params.format, rowCount: board.entries.length },
        },
      });
    }

    const baseName = `studyyatra-${params.scope}-${params.window}-${board.periodKey}`;
    if (params.format === "csv") {
      const header = "rank,display_name,avatar,zone,campus,score_km,progress_delta_km,track_status";
      const rows = board.entries.map((row) =>
        [
          row.rank,
          row.displayName,
          row.avatarVariant,
          row.zoneName ?? "Open Route",
          row.campusCode ?? "-",
          row.score,
          row.progressDeltaKm,
          row.trackLabel,
        ]
          .map(escapeCsvCell)
          .join(","),
      );
      return {
        contentType: "text/csv; charset=utf-8",
        filename: `${baseName}.csv`,
        body: [header, ...rows].join("\n"),
      };
    }

    const pdf = buildLeaderboardPdfBuffer({
      title: `StudyYatra Leaderboard Export — ${params.scope.toUpperCase()} (${params.window})`,
      subtitle: `${board.resetLabel} | Generated safely with StudyYatra privacy rules`,
      rows: board.entries,
    });

    this.logger?.info(
      { scope: params.scope, window: params.window, auditMode: params.auditMode },
      "Exported leaderboard PDF",
    );

    return {
      contentType: "application/pdf",
      filename: `${baseName}.pdf`,
      body: pdf,
    };
  }
}
