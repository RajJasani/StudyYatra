import type { PrismaClient, XpRule } from "@prisma/client";
import { DEFAULT_XP_RULES } from "@studyyatra/xp-engine";
import { describe, expect, it } from "vitest";
import { buildApp, type AppServices } from "../app.js";
import type { ReadinessProbes } from "../lib/probes.js";
import {
  CapturingMailer,
  InMemoryRateLimitStore,
  InMemorySessionStore,
  TEST_ENV,
} from "../test/inMemoryAuthHarness.js";
import type { RedisCacheClient } from "./xpRulesService.js";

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

function createBattlePrismaDouble(simulatedTxDelayMs = 0) {
  const campuses = new Map<string, { id: string; code: string; name: string }>();
  const sections = new Map<string, { id: string; campusId: string; code: string; name: string }>();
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
  rules.set("BATTLE_BONUS", {
    key: "BATTLE_BONUS",
    label: "Team Battle Bonus",
    amount: 25,
    formula: "BATTLE_CONFIGURED",
    dailyCap: null,
    perSourceUnique: true,
    enabled: true,
    updatedById: "admin-1",
    updatedAt: new Date(),
  });

  const battles: {
    id: string;
    title: string;
    battleType: "SECTION_VS_SECTION" | "CAMPUS_VS_CAMPUS";
    status: "SCHEDULED" | "LIVE" | "COMPLETED";
    problemType: string;
    ruleKey: string;
    problemSetJson: unknown;
    createdById: string | null;
    startsAt: Date;
    endsAt: Date;
    finalizedAt: Date | null;
    createdAt: Date;
  }[] = [];

  const battleTeams: {
    id: string;
    battleId: string;
    teamKey: string;
    teamName: string;
    sectionId: string | null;
    campusId: string | null;
    eligibleCount: number;
    participantCount: number;
    totalXp: number;
    submissionCount: number;
    updatedAt: Date;
  }[] = [];

  const battleSubmissions: {
    id: string;
    battleId: string;
    battleTeamId: string;
    userId: string;
    sourceType: string;
    sourceId: string;
    xpAwarded: number;
    createdAt: Date;
  }[] = [];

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

  const auditLogs: { action: string; entityId: string }[] = [];
  const notifications: { userId: string; type: string; title: string; body: string }[] = [];

  const db: Record<string, unknown> = {
    xpRule: { findMany: async () => Array.from(rules.values()) },
    campus: {
      findMany: async ({ where }: { where?: { id?: { in: string[] } } } = {}) =>
        Array.from(campuses.values()).filter((c) => !where?.id?.in || where.id.in.includes(c.id)),
    },
    section: {
      findMany: async ({ where }: { where?: { id?: { in: string[] } } } = {}) =>
        Array.from(sections.values())
          .filter((s) => !where?.id?.in || where.id.in.includes(s.id))
          .map((s) => ({ ...s, campus: campuses.get(s.campusId)! })),
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
      findMany: async ({
        where,
      }: {
        where?: { id?: { in: string[] }; role?: string; optOutLeaderboard?: boolean };
      } = {}) =>
        Array.from(users.values()).filter((u) => {
          if (where?.id?.in && !where.id.in.includes(u.id)) return false;
          if (where?.role && u.role !== where.role) return false;
          if (
            where?.optOutLeaderboard !== undefined &&
            u.optOutLeaderboard !== where.optOutLeaderboard
          ) {
            return false;
          }
          return true;
        }),
      count: async ({
        where,
      }: {
        where?: { role?: string; sectionId?: string; campusId?: string };
      } = {}) =>
        Array.from(users.values()).filter(
          (u) =>
            (!where?.role || u.role === where.role) &&
            (!where?.sectionId || u.sectionId === where.sectionId) &&
            (!where?.campusId || u.campusId === where.campusId),
        ).length,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = users.get(where.id);
        if (!u) throw new Error("User not found");
        const next = { ...u, ...data };
        users.set(where.id, next);
        return next;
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
      count: async ({ where }: { where: { userId: string; ruleKey: string; status: string } }) =>
        xpEvents.filter(
          (e) =>
            e.userId === where.userId && e.ruleKey === where.ruleKey && e.status === where.status,
        ).length,
      aggregate: async ({ where }: { where: { userId: string; status: string } }) => ({
        _sum: {
          amount: xpEvents
            .filter((e) => e.userId === where.userId && e.status === where.status)
            .reduce((sum, e) => sum + e.amount, 0),
        },
      }),
      groupBy: async () => [],
      create: async ({ data }: { data: (typeof xpEvents)[number] }) => {
        const dup = xpEvents.some(
          (e) =>
            e.userId === data.userId &&
            e.ruleKey === data.ruleKey &&
            e.sourceType === data.sourceType &&
            e.sourceId === data.sourceId,
        );
        if (dup) throw new Error("Duplicate xpEvent");
        const row = {
          ...data,
          id: `xp-${xpEvents.length + 1}`,
          createdAt: data.createdAt ?? new Date(),
        };
        xpEvents.push(row);
        return row;
      },
      createMany: async ({ data }: { data: (typeof xpEvents)[number][] }) => {
        let count = 0;
        for (const item of data) {
          const dup = xpEvents.some(
            (e) =>
              e.userId === item.userId &&
              e.ruleKey === item.ruleKey &&
              e.sourceType === item.sourceType &&
              e.sourceId === item.sourceId,
          );
          if (dup) continue;
          xpEvents.push({ ...item, id: `xp-${xpEvents.length + 1}` });
          count += 1;
        }
        return { count };
      },
    },
    battle: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const b = battles.find((row) => row.id === where.id);
        if (!b) return null;
        return { ...b, teams: battleTeams.filter((t) => t.battleId === b.id) };
      },
      findMany: async ({
        where,
      }: {
        where?: { finalizedAt?: null; endsAt?: { lte: Date } };
      } = {}) =>
        battles.filter((b) => {
          if (where?.finalizedAt === null && b.finalizedAt !== null) return false;
          if (where?.endsAt?.lte && b.endsAt > where.endsAt.lte) return false;
          return true;
        }),
      create: async ({ data }: { data: (typeof battles)[number] }) => {
        const row = {
          ...data,
          id: `btl-${battles.length + 1}`,
          finalizedAt: null,
          createdAt: new Date(),
        };
        battles.push(row);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: string; status?: string; finalizedAt?: null };
        data: Partial<(typeof battles)[number]>;
      }) => {
        let count = 0;
        for (const b of battles) {
          if (where.id && b.id !== where.id) continue;
          if (where.status && b.status !== where.status) continue;
          if (where.finalizedAt === null && b.finalizedAt !== null) continue;
          Object.assign(b, data);
          count += 1;
        }
        return { count };
      },
    },
    battleTeam: {
      findMany: async ({ where }: { where: { battleId: string } }) =>
        battleTeams.filter((t) => t.battleId === where.battleId),
      createMany: async ({ data }: { data: (typeof battleTeams)[number][] }) => {
        for (const item of data) {
          battleTeams.push({
            ...item,
            id: `btm-${battleTeams.length + 1}`,
            totalXp: 0,
            submissionCount: 0,
            participantCount: 0,
            updatedAt: new Date(),
          });
        }
        return { count: data.length };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { totalXp: number; submissionCount: number; participantCount: number };
      }) => {
        const t = battleTeams.find((row) => row.id === where.id)!;
        Object.assign(t, data, { updatedAt: new Date() });
        return t;
      },
    },
    battleSubmission: {
      findMany: async ({ where }: { where: { battleId: string } }) =>
        battleSubmissions.filter((s) => s.battleId === where.battleId),
      createMany: async ({ data }: { data: (typeof battleSubmissions)[number][] }) => {
        let count = 0;
        for (const item of data) {
          const dup = battleSubmissions.some(
            (s) =>
              s.battleId === item.battleId &&
              s.userId === item.userId &&
              s.sourceType === item.sourceType &&
              s.sourceId === item.sourceId,
          );
          if (dup) continue;
          battleSubmissions.push({ ...item, id: `bsub-${battleSubmissions.length + 1}` });
          count += 1;
        }
        return { count };
      },
    },
    streak: {
      findUnique: async () => null,
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "st-1",
        lastQualifiedDate: null,
        updatedAt: new Date(),
        ...data,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "st-1",
        userId: "u",
        currentStreak: 1,
        longestStreak: 1,
        lastQualifiedDate: new Date(),
        bonusAwardedAtStreak: 0,
        streakCycleNumber: 1,
        updatedAt: new Date(),
        ...data,
      }),
    },
    freezeToken: {
      count: async () => 2,
      createMany: async () => ({ count: 0 }),
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    badge: { findMany: async () => [], findUnique: async () => null },
    userBadge: { findMany: async () => [] },
    quest: { findMany: async () => [], findUnique: async () => null },
    questProgress: { findMany: async () => [] },
    testResult: { findMany: async () => [] },
    league: { findMany: async () => [], findFirst: async () => null },
    leagueMembership: { findMany: async () => [], findFirst: async () => null },
    notification: {
      findFirst: async () => null,
      findMany: async () => [],
      count: async () => 0,
      create: async ({
        data,
      }: {
        data: { userId: string; type: string; title: string; body: string };
      }) => {
        notifications.push(data);
        return {
          ...data,
          id: `nt-${notifications.length}`,
          channel: "IN_APP",
          localDateKey: null,
          readAt: null,
          createdAt: new Date(),
        };
      },
    },
    auditLog: {
      create: async ({ data }: { data: { action: string; entityId: string } }) => {
        auditLogs.push(data);
        return data;
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      if (simulatedTxDelayMs > 0) {
        await new Promise((r) => setTimeout(r, simulatedTxDelayMs));
      }
      return fn(db);
    },
  };

  return {
    prisma: db as unknown as PrismaClient,
    campuses,
    sections,
    users,
    battles,
    battleTeams,
    battleSubmissions,
    xpEvents,
    auditLogs,
    notifications,
  };
}

describe("Station vs Station & Junction vs Junction Battles", () => {
  it("handles a 300-user simultaneous submission burst under slow DB with zero lost submissions, scoreboard < 2s, fair participation normalization, and duplicate idempotency", async () => {
    const db = createBattlePrismaDouble(40); // 40ms simulated slow Postgres batch write
    db.campuses.set("camp-blr", { id: "camp-blr", code: "MSOT-BLR", name: "MSOT Bengaluru" });
    db.sections.set("sec-big", {
      id: "sec-big",
      campusId: "camp-blr",
      code: "SEC-BIG",
      name: "Section Big (220)",
    });
    db.sections.set("sec-small", {
      id: "sec-small",
      campusId: "camp-blr",
      code: "SEC-SMALL",
      name: "Section Small (80)",
    });

    db.users.set("fac-1", {
      id: "fac-1",
      email: "fac@msot.studyyatra.in",
      name: "Prof. Kulkarni",
      displayAlias: "Stationmaster",
      role: "FACULTY",
      campusId: "camp-blr",
      sectionId: null,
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
      facultySections: [{ sectionId: "sec-big" }, { sectionId: "sec-small" }],
    });

    // Seed 300 students: 220 in Section Big, 80 in Section Small
    for (let i = 1; i <= 300; i += 1) {
      const secId = i <= 220 ? "sec-big" : "sec-small";
      db.users.set(`stu-${i}`, {
        ...db.users.get("fac-1")!,
        id: `stu-${i}`,
        email: `stu${i}@msot.studyyatra.in`,
        name: `Real Student ${i}`,
        displayAlias: `Train Rider #${i}`,
        role: "STUDENT",
        sectionId: secId,
        isAnonymous: i === 221, // Anonymize MVP #1 in small team to verify privacy too!
        facultySections: [],
      });
    }

    const sessions = new InMemorySessionStore();
    const rateLimiter = new InMemoryRateLimitStore();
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
      redisCache: new MemoryRedisCache(),
      mailer: new CapturingMailer(),
      enableLogger: false,
    });

    const facSession = await sessions.createSession("fac-1", "FACULTY");
    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 600_000).toISOString();

    const createRes = await app.inject({
      method: "POST",
      url: "/faculty/battles",
      headers: {
        cookie: `sy_session=${facSession.sessionId}; sy_csrf=${facSession.data.csrfToken}`,
        "x-csrf-token": facSession.data.csrfToken,
      },
      payload: {
        title: "300-Rider Station Burst Race",
        battleType: "SECTION_VS_SECTION",
        problemType: "CODING",
        ruleKey: "CODING_PROBLEM",
        teamTargetIds: ["sec-big", "sec-small"],
        startsAt,
        endsAt,
        problems: [
          { id: "easy-1", title: "Easy Problem", difficulty: "EASY" },
          { id: "med-1", title: "Medium Problem", difficulty: "MEDIUM" },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const battleId = createRes.json().battle.id as string;

    // Pre-mint 300 authenticated sessions before starting burst timer
    const studentSessions = await Promise.all(
      Array.from({ length: 300 }, (_, idx) => sessions.createSession(`stu-${idx + 1}`, "STUDENT")),
    );

    const services = (app as unknown as { engagementServices: AppServices }).engagementServices;

    // Fire 300 simultaneous HTTP POSTs!
    // 220 big-section students solve EASY (10 km each -> 2200 total, avg 10.0 km/participant)
    // 80 small-section students solve MEDIUM (20 km each -> 1600 total, avg 20.0 km/participant)
    const burstStartMs = Date.now();
    const responses = await Promise.all(
      studentSessions.map((sess, idx) => {
        const problemId = idx < 220 ? "easy-1" : "med-1";
        return app.inject({
          method: "POST",
          url: `/battles/${battleId}/submit`,
          headers: {
            cookie: `sy_session=${sess.sessionId}; sy_csrf=${sess.data.csrfToken}`,
            "x-csrf-token": sess.data.csrfToken,
          },
          payload: { problemId },
        });
      }),
    );

    const burstReplyMs = Date.now() - burstStartMs;
    expect(responses.every((r) => r.statusCode === 202)).toBe(true);

    // Live Socket.IO scoreboard fan-out updates cleanly well under 2 seconds!
    const emitted = await services.realtimeHub.flushBattleBroadcasts();
    const totalScoreboardLatencyMs = Date.now() - burstStartMs;
    expect(totalScoreboardLatencyMs).toBeLessThan(2000);
    expect(burstReplyMs).toBeLessThan(2000);
    expect(emitted).toHaveLength(1);

    const liveBoard = emitted[0]!;
    expect(liveBoard.teams[0]?.teamKey).toBe("MSOT-BLR-SEC-SMALL"); // Smaller team leads on per-participant avg (20 > 10)!
    expect(liveBoard.teams[0]?.perParticipantAvg).toBe(20);
    expect(liveBoard.teams[0]?.totalXp).toBe(1600);
    expect(liveBoard.teams[1]?.teamKey).toBe("MSOT-BLR-SEC-BIG");
    expect(liveBoard.teams[1]?.perParticipantAvg).toBe(10);
    expect(liveBoard.teams[1]?.totalXp).toBe(2200);

    // Duplicate idempotency check: same user sends 10 rapid retries for the same problem
    const retryResponses = await Promise.all(
      Array.from({ length: 10 }, () =>
        app.inject({
          method: "POST",
          url: `/battles/${battleId}/submit`,
          headers: {
            cookie: `sy_session=${studentSessions[0]!.sessionId}; sy_csrf=${studentSessions[0]!.data.csrfToken}`,
            "x-csrf-token": studentSessions[0]!.data.csrfToken,
          },
          payload: { problemId: "easy-1" },
        }),
      ),
    );
    expect(retryResponses.every((r) => r.json().duplicate === true)).toBe(true);

    // Drain batch persistence worker cleanly and assert zero lost submissions!
    await services.battleBatchWorker.flushAll(50);
    expect(db.battleSubmissions).toHaveLength(300);
    expect(db.xpEvents).toHaveLength(300);

    // Verify MVP anonymity on scoreboard viewed by another student
    const boardRes = await app.inject({
      method: "GET",
      url: `/battles/${battleId}`,
      headers: { cookie: `sy_session=${studentSessions[0]!.sessionId}` },
    });
    expect(boardRes.statusCode).toBe(200);
    expect(boardRes.body).not.toContain("Real Student 221");
    expect(boardRes.body).toContain("Train Rider #221");

    await app.close();
  });

  it("enforces exact battle deadlines, closes with normalized winners + MVPs + XP bonus, and enforces Faculty RBAC", async () => {
    const db = createBattlePrismaDouble(0);
    db.campuses.set("camp-1", { id: "camp-1", code: "MSOT-BLR", name: "MSOT Bengaluru" });
    db.campuses.set("camp-2", { id: "camp-2", code: "MSOT-PUN", name: "MSOT Pune" });
    db.sections.set("sec-1", { id: "sec-1", campusId: "camp-1", code: "SEC-A", name: "Sec A" });
    db.sections.set("sec-2", { id: "sec-2", campusId: "camp-2", code: "SEC-B", name: "Sec B" });

    const baseUser = {
      id: "fac-1",
      email: "fac@msot.studyyatra.in",
      name: "Prof. Iyer",
      displayAlias: "Iyer Guard",
      role: "FACULTY" as const,
      campusId: "camp-1",
      sectionId: null,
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
    };
    db.users.set("fac-1", baseUser);
    db.users.set("stu-blr", {
      ...baseUser,
      id: "stu-blr",
      email: "s1@msot.studyyatra.in",
      name: "Aarav",
      role: "STUDENT",
      campusId: "camp-1",
      sectionId: "sec-1",
    });
    db.users.set("stu-pun", {
      ...baseUser,
      id: "stu-pun",
      email: "s2@msot.studyyatra.in",
      name: "Meera",
      role: "STUDENT",
      campusId: "camp-2",
      sectionId: "sec-2",
    });

    const sessions = new InMemorySessionStore();
    const rateLimiter = new InMemoryRateLimitStore();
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
      redisCache: new MemoryRedisCache(),
      mailer: new CapturingMailer(),
      enableLogger: false,
    });

    const facSession = await sessions.createSession("fac-1", "FACULTY");
    const blrSession = await sessions.createSession("stu-blr", "STUDENT");
    const punSession = await sessions.createSession("stu-pun", "STUDENT");
    const services = (app as unknown as { engagementServices: AppServices }).engagementServices;

    // Student cannot create battles (403)
    const denied = await app.inject({
      method: "POST",
      url: "/faculty/battles",
      headers: {
        cookie: `sy_session=${blrSession.sessionId}; sy_csrf=${blrSession.data.csrfToken}`,
        "x-csrf-token": blrSession.data.csrfToken,
      },
      payload: {
        title: "Unauthorized",
        battleType: "CAMPUS_VS_CAMPUS",
        problemType: "QUIZ",
        ruleKey: "DAILY_QUIZ",
        teamTargetIds: ["camp-1", "camp-2"],
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 60_000).toISOString(),
        problems: [
          {
            id: "q1",
            title: "Time complexity",
            difficulty: "EASY",
            options: ["O(1)", "O(n)"],
            correctOptionIndex: 0,
          },
        ],
      },
    });
    expect(denied.statusCode).toBe(403);

    // Faculty creates scheduled Junction vs Junction QUIZ battle starting cleanly in future
    const t0 = new Date("2026-12-14T10:00:00.000Z");
    const start = new Date("2026-12-14T10:05:00.000Z");
    const end = new Date("2026-12-14T10:15:00.000Z");

    const battle = await services.battleService.createBattle(
      "fac-1",
      {
        title: "BLR vs PUN Speed Quiz",
        battleType: "CAMPUS_VS_CAMPUS",
        problemType: "QUIZ",
        ruleKey: "DAILY_QUIZ",
        teamTargetIds: ["camp-1", "camp-2"],
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        problems: [
          {
            id: "q1",
            title: "Binary Search",
            difficulty: "MEDIUM",
            options: ["O(n)", "O(log n)"],
            correctOptionIndex: 1,
          },
        ],
      },
      t0,
    );

    // Reject before startsAt
    await expect(
      services.battleService.submitToBattle({
        battleId: battle!.id,
        userId: "stu-blr",
        input: { problemId: "q1", selectedOptionIndex: 1 },
        now: new Date("2026-12-14T10:04:59.999Z"),
      }),
    ).rejects.toThrow(/not departed/i);

    // Accept inside active window: stu-blr answers RIGHT (+20), stu-pun answers WRONG (0)
    await services.battleService.submitToBattle({
      battleId: battle!.id,
      userId: "stu-blr",
      input: { problemId: "q1", selectedOptionIndex: 1 },
      now: new Date("2026-12-14T10:06:00.000Z"),
    });
    await services.battleService.submitToBattle({
      battleId: battle!.id,
      userId: "stu-pun",
      input: { problemId: "q1", selectedOptionIndex: 0 },
      now: new Date("2026-12-14T10:06:05.000Z"),
    });

    // Reject cleanly AT exact endsAt deadline and trigger close
    await expect(
      services.battleService.submitToBattle({
        battleId: battle!.id,
        userId: "stu-pun",
        input: { problemId: "q1", selectedOptionIndex: 1 },
        now: end,
      }),
    ).rejects.toThrow(/deadline has closed/i);

    // Verify battle status is COMPLETED, MVP set, and post-battle bonus XP awarded cleanly (idempotent!)
    const closedBoard = await services.battleService.getBattleScoreboard(
      battle!.id,
      "stu-blr",
      end,
    );
    expect(closedBoard?.status).toBe("COMPLETED");
    expect(closedBoard?.teams[0]?.teamKey).toBe("MSOT-BLR");
    expect(closedBoard?.mvps[0]?.displayName).toBe("Aarav");

    const bonusEvents = db.xpEvents.filter(
      (e) => e.ruleKey === "BATTLE_BONUS" && e.sourceId === battle!.id,
    );
    expect(bonusEvents).toHaveLength(2);
    expect(bonusEvents.find((e) => e.userId === "stu-blr")?.amount).toBe(25);
    expect(bonusEvents.find((e) => e.userId === "stu-pun")?.amount).toBe(15);

    // Re-running finalizeBattle must not double-award
    const secondFinalize = await services.battleService.finalizeBattle(battle!.id, end);
    expect(secondFinalize).toBe(false);
    expect(
      db.xpEvents.filter((e) => e.ruleKey === "BATTLE_BONUS" && e.sourceId === battle!.id),
    ).toHaveLength(2);

    // Verify GET /battles & /faculty/battles/metadata respond cleanly
    const metaRes = await app.inject({
      method: "GET",
      url: "/faculty/battles/metadata",
      headers: { cookie: `sy_session=${facSession.sessionId}` },
    });
    expect(metaRes.statusCode).toBe(200);
    expect(punSession.data.userId).toBe("stu-pun");

    await app.close();
  });
});
