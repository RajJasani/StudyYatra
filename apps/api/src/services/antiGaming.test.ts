import { describe, expect, it } from "vitest";
import { buildApp, type AppServices } from "../app.js";
import type { ReadinessProbes } from "../lib/probes.js";
import {
  CapturingMailer,
  InMemoryRateLimitStore,
  InMemorySessionStore,
  TEST_ENV,
} from "../test/inMemoryAuthHarness.js";
import {
  ControllableCodingPlatformClient,
  createIntegrityPrismaDouble,
} from "../test/integrityHarness.js";
import { computeTextCodeSimilarity } from "./antiGamingService.js";
import type { RedisCacheClient } from "./xpRulesService.js";

class MemoryRedisCache implements RedisCacheClient {
  private readonly store = new Map<string, string>();
  public async get(key: string) {
    return this.store.get(key) ?? null;
  }
  public async set(key: string, value: string) {
    this.store.set(key, value);
    return "OK";
  }
  public async del(key: string) {
    return this.store.delete(key) ? 1 : 0;
  }
}

describe("Anti-Gaming Defences, Coding Verification & Faculty Void Overrides", () => {
  it("enforces quiz rate limits across user/IP/device, flags fast responses, and locks attempts after submit", async () => {
    const db = createIntegrityPrismaDouble();
    db.courses.set("c1", {
      id: "c1",
      code: "PY101",
      title: "Python",
      routeName: "Python Express",
      routeColor: "#FF9F1C",
    });
    db.topics.set("t1", {
      id: "t1",
      courseId: "c1",
      weekNumber: 1,
      stationCode: "PY-W01",
      title: "Basics",
    });
    for (let i = 1; i <= 3; i += 1) {
      db.questions.push({
        id: `q-${i}`,
        topicId: "t1",
        difficulty: "EASY",
        language: "en",
        prompt: `Q${i}`,
        optionsJson: ["A", "B", "C", "D"],
        correctOptionIndex: 1,
        explanation: "B",
        explanationHi: null,
        explanationHinglish: null,
        status: "APPROVED",
      });
    }
    db.users.set("stu-1", {
      id: "stu-1",
      email: "s1@msot.studyyatra.in",
      name: "Student 1",
      displayAlias: "Express 1",
      role: "STUDENT",
      campusId: "c1",
      sectionId: "s1",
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

    const sess = await sessions.createSession("stu-1", "STUDENT");
    let attemptId = "";
    let rateLimited = false;

    for (let i = 0; i < 14; i += 1) {
      const res = await app.inject({
        method: "POST",
        url: "/quiz/daily/start",
        headers: {
          cookie: `sy_session=${sess.sessionId}; sy_csrf=${sess.data.csrfToken}`,
          "x-csrf-token": sess.data.csrfToken,
          "x-device-id": "dev-spam-1",
        },
        payload: { courseId: "c1", weekNumber: 1 },
      });
      if (res.statusCode === 200) attemptId = res.json().attemptId as string;
      if (res.statusCode === 429) rateLimited = true;
    }

    expect(rateLimited).toBe(true);
    expect(db.integrityFlags.some((f) => f.flagType === "QUIZ_SPAM")).toBe(true);

    // Complete quiz rapidly (< 2000ms flags FAST_RESPONSE), then try answering again -> locked (409)
    for (let i = 1; i <= 3; i += 1) {
      const ansRes = await app.inject({
        method: "POST",
        url: `/quiz/daily/${attemptId}/answer`,
        headers: {
          cookie: `sy_session=${sess.sessionId}; sy_csrf=${sess.data.csrfToken}`,
          "x-csrf-token": sess.data.csrfToken,
        },
        payload: {
          questionId: `q-${i}`,
          selectedIndex: 1,
          responseTimeMs: i === 1 ? 450 : 3000,
          copyPasteDetected: false,
        },
      });
      expect(ansRes.statusCode).toBe(200);
    }
    expect(db.integrityFlags.some((f) => f.flagType === "FAST_RESPONSE")).toBe(true);

    const lockedRes = await app.inject({
      method: "POST",
      url: `/quiz/daily/${attemptId}/answer`,
      headers: {
        cookie: `sy_session=${sess.sessionId}; sy_csrf=${sess.data.csrfToken}`,
        "x-csrf-token": sess.data.csrfToken,
      },
      payload: {
        questionId: "q-1",
        selectedIndex: 1,
        responseTimeMs: 4000,
        copyPasteDetected: false,
      },
    });
    expect(lockedRes.statusCode).toBe(409);

    await app.close();
  });

  it("detects copy-pasted code similarity, answer-sharing clusters, and statistical XP spikes", async () => {
    const db = createIntegrityPrismaDouble();
    for (const id of ["s1", "s2", "s3", "s4"]) {
      db.users.set(id, {
        id,
        email: `${id}@msot.studyyatra.in`,
        name: `Student ${id}`,
        displayAlias: `Alias ${id}`,
        role: "STUDENT",
        campusId: "c1",
        sectionId: "sec1",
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

    const sessions = new InMemorySessionStore();
    const probes: ReadinessProbes = {
      checkDatabase: async () => true,
      checkRedis: async () => true,
    };
    const app = await buildApp({
      env: TEST_ENV,
      probes,
      prisma: db.prisma,
      sessions,
      rateLimiter: new InMemoryRateLimitStore(),
      redisCache: new MemoryRedisCache(),
      mailer: new CapturingMailer(),
      enableLogger: false,
    });
    const services = (app as unknown as { engagementServices: AppServices }).engagementServices;

    // 1. Copy-paste code with renamed variables vs genuinely different implementation
    const codeA = "def fact(n):\n  if n <= 1:\n    return 1\n  return n * fact(n - 1)";
    const codeB = "def fact(num):\n  if num <= 1:\n    return 1\n  return num * fact(num - 1)";
    const codeC =
      "def fact(n):\n  acc = 1\n  for k in range(2, n + 1):\n    acc = acc * k\n  return acc";
    expect(computeTextCodeSimilarity(codeA, codeB)).toBeGreaterThanOrEqual(0.8);
    expect(computeTextCodeSimilarity(codeA, codeC)).toBeLessThan(0.5);

    const storedA = await services.antiGaming.evaluateAndStoreCodeAnswer({
      userId: "s1",
      questionKey: "DS:rec-1",
      rawText: codeA,
    });
    expect(storedA.flagged).toBe(false);

    const storedB = await services.antiGaming.evaluateAndStoreCodeAnswer({
      userId: "s2",
      questionKey: "DS:rec-1",
      rawText: codeB,
    });
    expect(storedB.flagged).toBe(true);
    expect(storedB.matchedUserIds).toEqual(["s1"]);

    // 2. Answer-sharing cluster (3 students picking identical wrong answer within 20s)
    const now = new Date();
    ["s1", "s2", "s3"].forEach((uid, idx) => {
      db.quizAnswers.push({
        id: `qa-${idx}`,
        attemptId: `att-${idx}`,
        questionId: "q-cluster",
        userId: uid,
        selectedIndex: 2,
        isCorrect: false,
        responseTimeMs: 3000,
        copyPasteDetected: false,
        answeredAt: new Date(now.getTime() + idx * 5000),
      });
    });
    const clusters = await services.antiGaming.detectAnswerSharingClusters({
      questionId: "q-cluster",
    });
    expect(clusters.clustersDetected).toBe(1);
    expect(clusters.flaggedClusters[0]?.userIds).toEqual(["s1", "s2", "s3"]);

    // 3. XP spike z-score detection vs 14-day personal baseline
    for (let d = 2; d <= 14; d += 1) {
      db.xpEvents.push({
        id: `hist-s1-${d}`,
        userId: "s1",
        ruleKey: "DAILY_QUIZ",
        sourceType: "Q",
        sourceId: `q-${d}`,
        amount: 20,
        status: "ACTIVE",
        voidReason: null,
        voidedById: null,
        voidedAt: null,
        createdAt: new Date(now.getTime() - d * 86_400_000),
      });
    }
    db.xpEvents.push({
      id: "spike-s1",
      userId: "s1",
      ruleKey: "CLUB_DAY",
      sourceType: "MANUAL",
      sourceId: "spike-1",
      amount: 260,
      status: "ACTIVE",
      voidReason: null,
      voidedById: null,
      voidedAt: null,
      createdAt: now,
    });
    const spikes = await services.antiGaming.detectXpSpikes({ referenceDate: now });
    expect(spikes.spikesDetected).toBe(1);
    expect(spikes.flaggedStudents[0]?.selfZScore).toBeGreaterThanOrEqual(2.5);

    await app.close();
  });

  it("verifies coding ownership tokens & solves, blocks fake/duplicate claims, enforces 10/day cap, falls back on API outage, and voids XP with neutral student notice", async () => {
    const db = createIntegrityPrismaDouble();
    const codingClient = new ControllableCodingPlatformClient();

    db.users.set("stu-1", {
      id: "stu-1",
      email: "s1@msot.studyyatra.in",
      name: "Aarav",
      displayAlias: "Express 1",
      role: "STUDENT",
      campusId: "c1",
      sectionId: "s1",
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
    db.users.set("fac-1", {
      ...db.users.get("stu-1")!,
      id: "fac-1",
      email: "fac@msot.studyyatra.in",
      role: "FACULTY",
    });

    const app = await buildApp({
      env: TEST_ENV,
      probes: { checkDatabase: async () => true, checkRedis: async () => true },
      prisma: db.prisma,
      sessions: new InMemorySessionStore(),
      rateLimiter: new InMemoryRateLimitStore(),
      redisCache: new MemoryRedisCache(),
      codingPlatformClient: codingClient,
      mailer: new CapturingMailer(),
      enableLogger: false,
    });
    const services = (app as unknown as { engagementServices: AppServices }).engagementServices;

    // 1. Ownership token & verification
    const prof = await services.codingVerification.requestOwnershipToken({
      userId: "stu-1",
      platform: "LEETCODE",
      handle: "aarav_dev",
    });
    await expect(
      services.codingVerification.verifyOwnership({ userId: "stu-1", platform: "LEETCODE" }),
    ).rejects.toThrow(/not found in your LEETCODE bio/i);

    codingClient.bios.set("LEETCODE:aarav_dev", `Bio ${prof.verificationToken}`);
    const verified = await services.codingVerification.verifyOwnership({
      userId: "stu-1",
      platform: "LEETCODE",
    });
    expect(verified.verifiedAt).not.toBeNull();

    // 2. Reject fake unsolved problem
    await expect(
      services.codingVerification.submitVerifiedSolve({
        userId: "stu-1",
        platform: "LEETCODE",
        externalProblemId: "unsolved-hard",
        problemTitle: "Unsolved Hard",
        difficulty: "HARD",
      }),
    ).rejects.toThrow(/not solved/i);
    expect(db.integrityFlags.some((f) => f.flagType === "FAKE_CODING_CLAIM")).toBe(true);

    // 3. Enforce 10/day coding cap & reject duplicates
    for (let i = 1; i <= 11; i += 1) {
      codingClient.solved.set(`LEETCODE:aarav_dev:prob-${i}`, true);
      const res = await services.codingVerification.submitVerifiedSolve({
        userId: "stu-1",
        platform: "LEETCODE",
        externalProblemId: `prob-${i}`,
        problemTitle: `Problem ${i}`,
        difficulty: "EASY",
      });
      expect(res.status).toBe(i <= 10 ? "VERIFIED" : "DAILY_CAP_REACHED");
    }

    await expect(
      services.codingVerification.submitVerifiedSolve({
        userId: "stu-1",
        platform: "LEETCODE",
        externalProblemId: "prob-1",
        problemTitle: "Problem 1",
        difficulty: "EASY",
      }),
    ).rejects.toThrow(/already been claimed/i);

    // 4. Outage fallback to faculty manual approval
    codingClient.simulateOutage = true;
    const pending = await services.codingVerification.submitVerifiedSolve({
      userId: "stu-1",
      platform: "LEETCODE",
      externalProblemId: "prob-offline",
      problemTitle: "Offline Solve",
      difficulty: "MEDIUM",
    });
    expect(pending.status).toBe("PENDING_FACULTY_VERIFICATION");
    expect(pending.xpAwarded).toBe(0);

    // 5. Faculty override voids an XpEvent preserving row + AuditLog + neutral notice
    const targetEventId = db.xpEvents[0]!.id;
    const beforeTotal = await services.xpLedger.getActiveXpTotal("stu-1");
    await services.xpLedger.voidXpEvent({
      eventId: targetEventId,
      voidedById: "fac-1",
      voidReason: "Verified answer sharing during lab",
    });
    const afterTotal = await services.xpLedger.getActiveXpTotal("stu-1");
    expect(afterTotal).toBe(beforeTotal - 10);
    expect(db.xpEvents[0]?.status).toBe("VOIDED");
    expect(db.auditLogs.some((l) => l.action === "XP_EVENT_VOIDED")).toBe(true);
    expect(db.notifications.some((n) => n.type === "XP_ADJUSTMENT_NOTICE")).toBe(true);

    await app.close();
  });
});
