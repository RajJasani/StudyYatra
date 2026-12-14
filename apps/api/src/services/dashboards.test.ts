import { describe, expect, it } from "vitest";
import { buildApp, type AppServices } from "../app.js";
import type { ReadinessProbes } from "../lib/probes.js";
import { createDashboardTestPrismaDouble } from "../test/dashboardHarness.js";
import {
  CapturingMailer,
  InMemoryRateLimitStore,
  InMemorySessionStore,
  TEST_ENV,
} from "../test/inMemoryAuthHarness.js";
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

function seedRealisticDataset() {
  const db = createDashboardTestPrismaDouble();
  const now = new Date();
  const twoDaysAgo = new Date(now.getTime() - 2 * 86_400_000);
  const eightDaysAgo = new Date(now.getTime() - 8 * 86_400_000);

  db.campuses.set("camp-blr", {
    id: "camp-blr",
    code: "MSOT-BLR",
    name: "MSOT Bengaluru",
    city: "Bengaluru",
  });
  db.campuses.set("camp-pun", {
    id: "camp-pun",
    code: "MSOT-PUN",
    name: "MSOT Pune",
    city: "Pune",
  });

  db.sections.set("sec-blr-a", {
    id: "sec-blr-a",
    campusId: "camp-blr",
    code: "SEC-A",
    name: "Bengaluru SEC-A",
    cohortYear: 2026,
  });
  db.sections.set("sec-pun-a", {
    id: "sec-pun-a",
    campusId: "camp-pun",
    code: "SEC-A",
    name: "Pune SEC-A",
    cohortYear: 2026,
  });

  // Faculty 1 assigned ONLY to sec-blr-a
  db.users.set("fac-blr", {
    id: "fac-blr",
    email: "kulkarni@msot.studyyatra.in",
    name: "Prof. Kulkarni",
    displayAlias: "Kulkarni Stationmaster",
    role: "FACULTY",
    campusId: "camp-blr",
    sectionId: null,
    isAnonymous: false,
    optOutLeaderboard: true,
    onboardingCompleted: true,
    timezone: "Asia/Kolkata",
    reminderHour: 20,
    telegramChatId: null,
    lastActiveAt: now,
    passwordHash: null,
    emailVerifiedAt: now,
    failedLoginAttempts: 0,
    lockedUntil: null,
    googleSub: null,
    createdAt: now,
    updatedAt: now,
  });
  db.facultySections.push({
    id: "fs-1",
    facultyId: "fac-blr",
    sectionId: "sec-blr-a",
  });

  db.users.set("admin-1", {
    ...db.users.get("fac-blr")!,
    id: "admin-1",
    email: "admin@msot.studyyatra.in",
    name: "Dr. Deshmukh",
    role: "ADMIN",
  });

  // 4 students in sec-blr-a:
  // - stu-1: active today, quiz completed today, anonymous = true (real name & email must stay hidden in CSV!)
  // - stu-2: active 2 days ago, quiz completed 2 days ago
  // - stu-3: silent for 8 days (must appear in silent 5+ days list)
  // - stu-4: silent for 8 days, never nudged
  // 1 student in sec-pun-a (NOT assigned to fac-blr):
  // - stu-pun: must NEVER leak into fac-blr metrics or actions!
  const students = [
    {
      id: "stu-1",
      name: "Aarav Secretname",
      email: "aarav.secret@msot.studyyatra.in",
      alias: "Deccan Express #001",
      campusId: "camp-blr",
      sectionId: "sec-blr-a",
      isAnonymous: true,
      lastActiveAt: now,
    },
    {
      id: "stu-2",
      name: "Diya Verma",
      email: "diya.verma@msot.studyyatra.in",
      alias: "Shatabdi Sprinter #002",
      campusId: "camp-blr",
      sectionId: "sec-blr-a",
      isAnonymous: false,
      lastActiveAt: twoDaysAgo,
    },
    {
      id: "stu-3",
      name: "Karthik Nair",
      email: "karthik.nair@msot.studyyatra.in",
      alias: "Konkan Passenger #003",
      campusId: "camp-blr",
      sectionId: "sec-blr-a",
      isAnonymous: false,
      lastActiveAt: eightDaysAgo,
    },
    {
      id: "stu-4",
      name: "Meera Reddy",
      email: "meera.reddy@msot.studyyatra.in",
      alias: "Malabar Mail #004",
      campusId: "camp-blr",
      sectionId: "sec-blr-a",
      isAnonymous: false,
      lastActiveAt: eightDaysAgo,
    },
    {
      id: "stu-pun",
      name: "Rohan Outside",
      email: "rohan.pun@msot.studyyatra.in",
      alias: "Mandovi Explorer #005",
      campusId: "camp-pun",
      sectionId: "sec-pun-a",
      isAnonymous: false,
      lastActiveAt: eightDaysAgo,
    },
  ];

  for (const s of students) {
    db.users.set(s.id, {
      id: s.id,
      email: s.email,
      name: s.name,
      displayAlias: s.alias,
      role: "STUDENT",
      campusId: s.campusId,
      sectionId: s.sectionId,
      isAnonymous: s.isAnonymous,
      optOutLeaderboard: false,
      onboardingCompleted: true,
      timezone: "Asia/Kolkata",
      reminderHour: 20,
      telegramChatId: null,
      lastActiveAt: s.lastActiveAt,
      passwordHash: null,
      emailVerifiedAt: now,
      failedLoginAttempts: 0,
      lockedUntil: null,
      googleSub: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  db.courses.set("c-py", {
    id: "c-py",
    code: "PY101",
    title: "Python Fundamentals",
    routeName: "Python Express",
    routeColor: "#FF9F1C",
  });
  db.topics.set("t-w1", {
    id: "t-w1",
    courseId: "c-py",
    weekNumber: 1,
    stationCode: "PY-W01",
    title: "Variables & Types",
  });
  db.topics.set("t-w4", {
    id: "t-w4",
    courseId: "c-py",
    weekNumber: 4,
    stationCode: "PY-W04",
    title: "Functions & Recursion",
  });

  db.questions.push(
    {
      id: "q-w1",
      topicId: "t-w1",
      difficulty: "EASY",
      language: "en",
      prompt: "What is type(3 // 2)?",
      optionsJson: ["int", "float", "str", "bool"],
      correctOptionIndex: 0,
      explanation: "int",
      status: "APPROVED",
      source: "MANUAL",
      createdAt: now,
    },
    {
      id: "q-w4",
      topicId: "t-w4",
      difficulty: "HARD",
      language: "en",
      prompt: "Recursion depth limit default?",
      optionsJson: ["100", "1000", "10000", "Unlimited"],
      correctOptionIndex: 1,
      explanation: "1000",
      status: "APPROVED",
      source: "AI",
      createdAt: now,
    },
    {
      id: "q-draft",
      topicId: "t-w4",
      difficulty: "MEDIUM",
      language: "en",
      prompt: "Draft AI question pending review?",
      optionsJson: ["A", "B"],
      correctOptionIndex: 0,
      explanation: "A",
      status: "DRAFT",
      source: "AI",
      createdAt: now,
    },
  );

  // Completed quizzes for stu-1 (today) and stu-2 (2 days ago) -> 2/4 = 50% completion rate in sec-blr-a
  db.quizAttempts.push(
    {
      id: "qa-1",
      userId: "stu-1",
      courseId: "c-py",
      quizDate: now,
      questionCount: 2,
      correctCount: 1,
      completedAt: now,
    },
    {
      id: "qa-2",
      userId: "stu-2",
      courseId: "c-py",
      quizDate: twoDaysAgo,
      questionCount: 2,
      correctCount: 1,
      completedAt: twoDaysAgo,
    },
    {
      id: "qa-pun",
      userId: "stu-pun",
      courseId: "c-py",
      quizDate: now,
      questionCount: 2,
      correctCount: 2,
      completedAt: now,
    },
  );

  // In sec-blr-a:
  // t-w1: stu-1 correct, stu-2 correct -> 2/2 = 100% (SMOOTH)
  // t-w4: stu-1 wrong, stu-2 wrong -> 0/2 = 0% (STRUGGLING)
  // stu-pun in sec-pun-a has t-w4 correct -> must NOT pollute sec-blr-a's 0%!
  db.quizAnswers.push(
    {
      id: "ans-1",
      attemptId: "qa-1",
      questionId: "q-w1",
      userId: "stu-1",
      isCorrect: true,
      answeredAt: now,
    },
    {
      id: "ans-2",
      attemptId: "qa-1",
      questionId: "q-w4",
      userId: "stu-1",
      isCorrect: false,
      answeredAt: now,
    },
    {
      id: "ans-3",
      attemptId: "qa-2",
      questionId: "q-w1",
      userId: "stu-2",
      isCorrect: true,
      answeredAt: twoDaysAgo,
    },
    {
      id: "ans-4",
      attemptId: "qa-2",
      questionId: "q-w4",
      userId: "stu-2",
      isCorrect: false,
      answeredAt: twoDaysAgo,
    },
    {
      id: "ans-p1",
      attemptId: "qa-pun",
      questionId: "q-w4",
      userId: "stu-pun",
      isCorrect: true,
      answeredAt: now,
    },
  );

  // XP events (last 7 days + outside section)
  db.xpEvents.push(
    {
      id: "xp-stu1-quiz",
      userId: "stu-1",
      ruleKey: "DAILY_QUIZ",
      sourceType: "DAILY_QUIZ",
      sourceId: "dq-1",
      amount: 20,
      status: "ACTIVE",
      voidReason: null,
      voidedById: null,
      voidedAt: null,
      metadata: { correctCount: 1, totalQuestions: 2 },
      createdAt: now,
    },
    {
      id: "xp-stu2-quiz",
      userId: "stu-2",
      ruleKey: "DAILY_QUIZ",
      sourceType: "DAILY_QUIZ",
      sourceId: "dq-2",
      amount: 20,
      status: "ACTIVE",
      voidReason: null,
      voidedById: null,
      voidedAt: null,
      metadata: { correctCount: 1, totalQuestions: 2 },
      createdAt: twoDaysAgo,
    },
    {
      id: "xp-pun-event",
      userId: "stu-pun",
      ruleKey: "DAILY_QUIZ",
      sourceType: "DAILY_QUIZ",
      sourceId: "dq-pun",
      amount: 25,
      status: "ACTIVE",
      voidReason: null,
      voidedById: null,
      voidedAt: null,
      metadata: { correctCount: 2, totalQuestions: 2 },
      createdAt: now,
    },
  );

  db.integrityFlags.push(
    {
      id: "flag-blr",
      flagType: "FAST_RESPONSE",
      severity: "MEDIUM",
      status: "OPEN",
      userId: "stu-1",
      summary: "Fast answer in sec-blr-a",
      similarityScore: null,
      zScore: null,
      createdAt: now,
    },
    {
      id: "flag-pun",
      flagType: "XP_SPIKE",
      severity: "HIGH",
      status: "OPEN",
      userId: "stu-pun",
      summary: "Spike in Pune campus",
      similarityScore: null,
      zScore: 3.1,
      createdAt: now,
    },
  );

  db.quests.push({
    id: "quest-rec",
    code: "FINISH_RECURSION",
    title: "Finish Recursion Quest",
    description: "Solve recursion stops",
    targetCount: 5,
    rewardXp: 50,
    active: true,
    courseId: "c-py",
    topicId: "t-w4",
    badgeId: null,
  });

  db.badges.push({
    id: "badge-1",
    code: "FIRST_QUIZ",
    name: "Signal Starter",
    category: "MILESTONE",
    iconKey: "first_quiz",
  });

  return db;
}

const HEALTH_PROBES: ReadinessProbes = {
  checkPostgres: async () => ({ status: "up", latencyMs: 2 }),
  checkRedis: async () => ({ status: "up", latencyMs: 1 }),
};

describe("Faculty & Admin Dashboards — Aggregation Accuracy, Materialized View Parity, Access Control & Live Rule Preview", () => {
  it("computes accurate section-scoped faculty analytics, matches Materialized View SQL & Direct Query parity, nudges once privately, and strips anonymous identities in CSV exports", async () => {
    const db = seedRealisticDataset();
    const sessions = new InMemorySessionStore();
    const app = await buildApp({
      env: TEST_ENV,
      probes: HEALTH_PROBES,
      prisma: db.prisma,
      sessions,
      rateLimiter: new InMemoryRateLimitStore(),
      redisCache: new MemoryRedisCache(),
      mailer: new CapturingMailer(),
      enableLogger: false,
    });

    const facSess = await sessions.createSession("fac-blr", "FACULTY");
    const stuSess = await sessions.createSession("stu-1", "STUDENT");

    const facHeaders = {
      cookie: `sy_session=${facSess.sessionId}; sy_csrf=${facSess.data.csrfToken}`,
      "x-csrf-token": facSess.data.csrfToken,
    };

    // 1. Direct query aggregation accuracy check
    const directRes = await app.inject({
      method: "GET",
      url: "/faculty/dashboard",
      headers: facHeaders,
    });
    expect(directRes.statusCode).toBe(200);
    const directData = directRes.json();

    expect(directData.aggregationSource).toBe("DIRECT_QUERY");
    expect(directData.sections).toHaveLength(1);
    expect(directData.sections[0].id).toBe("sec-blr-a");
    expect(directData.metrics.totalStudents).toBe(4);
    expect(directData.metrics.dailyActiveStudents).toBe(1); // only stu-1 active today
    expect(directData.metrics.weeklyActiveStudents).toBe(2); // stu-1 + stu-2
    expect(directData.metrics.quizCompletionRatePct).toBe(50); // 2/4 students
    expect(directData.metrics.pendingQuestionsCount).toBe(1);
    expect(directData.metrics.openFlagsCount).toBe(1); // excludes flag-pun!
    expect(directData.flaggedItems).toHaveLength(1);
    expect(directData.silentStudents.map((s: { id: string }) => s.id).sort()).toEqual([
      "stu-3",
      "stu-4",
    ]);

    const w1Station = directData.topicHeatmap.find(
      (t: { topicId: string }) => t.topicId === "t-w1",
    );
    const w4Station = directData.topicHeatmap.find(
      (t: { topicId: string }) => t.topicId === "t-w4",
    );
    expect(w1Station.accuracyPct).toBe(100);
    expect(w1Station.status).toBe("SMOOTH");
    // Ensures stu-pun's correct answer did NOT pollute fac-blr's struggling score on PY-W04
    expect(w4Station.accuracyPct).toBe(0);
    expect(w4Station.status).toBe("STRUGGLING");

    // 2. Second request hits Redis cache cleanly
    const cachedRes = await app.inject({
      method: "GET",
      url: "/faculty/dashboard",
      headers: facHeaders,
    });
    expect(cachedRes.json().cacheHit).toBe(true);

    // 3. Parity check against Materialized View SQL path
    db.setUseMaterializedViewSql(true);
    const mvRes = await app.inject({
      method: "GET",
      url: "/faculty/dashboard?refresh=true",
      headers: facHeaders,
    });
    expect(mvRes.statusCode).toBe(200);
    const mvData = mvRes.json();
    expect(mvData.aggregationSource).toBe("MATERIALIZED_VIEW");
    expect(mvData.metrics).toEqual(directData.metrics);
    expect(mvData.topicHeatmap).toEqual(directData.topicHeatmap);

    // 4. Access Control boundaries (RBAC + own-section enforcement)
    const stuDenied = await app.inject({
      method: "GET",
      url: "/faculty/dashboard",
      headers: { cookie: `sy_session=${stuSess.sessionId}` },
    });
    expect(stuDenied.statusCode).toBe(403);

    const otherSectionDenied = await app.inject({
      method: "GET",
      url: "/faculty/dashboard?sectionId=sec-pun-a",
      headers: facHeaders,
    });
    expect(otherSectionDenied.statusCode).toBe(403);

    const nudgeOutsideDenied = await app.inject({
      method: "POST",
      url: "/faculty/students/stu-pun/nudge",
      headers: facHeaders,
      payload: {},
    });
    expect(nudgeOutsideDenied.statusCode).toBe(403);

    const voidOutsideDenied = await app.inject({
      method: "POST",
      url: "/faculty/xp-events/xp-pun-event/void",
      headers: facHeaders,
      payload: { voidReason: "Trying outside section" },
    });
    expect(voidOutsideDenied.statusCode).toBe(403);

    const adminRouteDenied = await app.inject({
      method: "GET",
      url: "/admin/xp-rules",
      headers: facHeaders,
    });
    expect(adminRouteDenied.statusCode).toBe(403);

    // 5. Private gentle nudge sends once/day without public shaming
    const nudgeOk = await app.inject({
      method: "POST",
      url: "/faculty/students/stu-3/nudge",
      headers: facHeaders,
      payload: {},
    });
    expect(nudgeOk.statusCode).toBe(200);
    expect(nudgeOk.json().nudged).toBe(true);
    expect(db.notifications).toHaveLength(1);
    expect(db.notifications[0]?.type).toBe("FACULTY_GENTLE_NUDGE");

    const nudgeDup = await app.inject({
      method: "POST",
      url: "/faculty/students/stu-3/nudge",
      headers: facHeaders,
      payload: {},
    });
    expect(nudgeDup.statusCode).toBe(200);
    expect(nudgeDup.json().alreadyNudgedToday).toBe(true);
    expect(db.notifications).toHaveLength(1);

    // 6. Privacy-safe CSV export hides anonymous student's real name & email while excluding outside sections
    const csvRes = await app.inject({
      method: "GET",
      url: "/faculty/dashboard/export",
      headers: facHeaders,
    });
    expect(csvRes.statusCode).toBe(200);
    const csvBody = csvRes.body;
    expect(csvBody).toContain("Deccan Express #001");
    expect(csvBody).not.toContain("Aarav Secretname");
    expect(csvBody).not.toContain("aarav.secret@msot.studyyatra.in");
    expect(csvBody).not.toContain("Rohan Outside");
    expect(csvBody).toContain("Diya Verma");

    await app.close();
  });

  it("validates & previews Admin XP rule changes before saving, writes audit history, manages roles/quests/health, and updates live engine state", async () => {
    const db = seedRealisticDataset();
    const sessions = new InMemorySessionStore();
    const app = await buildApp({
      env: TEST_ENV,
      probes: HEALTH_PROBES,
      prisma: db.prisma,
      sessions,
      rateLimiter: new InMemoryRateLimitStore(),
      redisCache: new MemoryRedisCache(),
      mailer: new CapturingMailer(),
      enableLogger: false,
    });
    const services = (app as unknown as { engagementServices: AppServices }).engagementServices;

    const adminSess = await sessions.createSession("admin-1", "ADMIN");
    const adminHeaders = {
      cookie: `sy_session=${adminSess.sessionId}; sy_csrf=${adminSess.data.csrfToken}`,
      "x-csrf-token": adminSess.data.csrfToken,
    };

    // 1. Preview effect of doubling DAILY_QUIZ base + per-correct bonus before saving
    // Existing 7d events in dataset: stu-1 (20) + stu-2 (20) + stu-pun (25) = 65 km
    // Draft formula "BASE + 10 * correctCount" with amount=20:
    // stu-1 (1 correct) => 30, stu-2 (1 correct) => 30, stu-pun (2 correct) => 40 => Total 100 km (+35 km delta)
    const previewRes = await app.inject({
      method: "POST",
      url: "/admin/xp-rules/DAILY_QUIZ/preview",
      headers: adminHeaders,
      payload: {
        amount: 20,
        formula: "BASE + 10 * correctCount",
        dailyCap: 1,
        perSourceUnique: true,
        enabled: true,
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json();
    expect(preview.valid).toBe(true);
    expect(preview.affectedEventsCount).toBe(3);
    expect(preview.currentTotalXp).toBe(65);
    expect(preview.projectedTotalXp).toBe(100);
    expect(preview.deltaXp).toBe(35);
    expect(preview.scenarios).toHaveLength(3);

    // Invalid formula is rejected cleanly before saving
    const badPreview = await app.inject({
      method: "POST",
      url: "/admin/xp-rules/DAILY_QUIZ/preview",
      headers: adminHeaders,
      payload: {
        amount: 20,
        formula: "eval(process.exit(1))",
        dailyCap: 1,
        perSourceUnique: true,
        enabled: true,
      },
    });
    expect(badPreview.json().valid).toBe(false);

    const badSave = await app.inject({
      method: "PUT",
      url: "/admin/xp-rules/DAILY_QUIZ",
      headers: adminHeaders,
      payload: {
        amount: 20,
        formula: "bad_formula()",
        dailyCap: 1,
        perSourceUnique: true,
        enabled: true,
        reason: "Testing validation",
      },
    });
    expect(badSave.statusCode).toBe(400);

    // 2. Save live rule update -> writes AuditLog & takes effect immediately via XP ledger
    const saveRes = await app.inject({
      method: "PUT",
      url: "/admin/xp-rules/ATTEND_CLASS",
      headers: adminHeaders,
      payload: {
        amount: 15,
        formula: "FIXED",
        dailyCap: null,
        perSourceUnique: true,
        enabled: true,
        reason: "Boost attendance weight during exam prep week",
      },
    });
    expect(saveRes.statusCode).toBe(200);
    expect(saveRes.json().rule.amount).toBe(15);

    const awardResult = await services.xpLedger.awardXpForEvent({
      userId: "stu-2",
      ruleKey: "ATTEND_CLASS",
      sourceType: "ATTENDANCE",
      sourceId: "live-check-1",
      verifiedSource: true,
      payload: { present: true },
    });
    expect(awardResult.awarded).toBe(true);
    expect(awardResult.amount).toBe(15);

    const rulesHistoryRes = await app.inject({
      method: "GET",
      url: "/admin/xp-rules",
      headers: adminHeaders,
    });
    expect(rulesHistoryRes.json().history[0].ruleKey).toBe("ATTEND_CLASS");

    // 3. Manage User Roles & Faculty Sections
    const userPatchRes = await app.inject({
      method: "PATCH",
      url: "/admin/users/fac-blr",
      headers: adminHeaders,
      payload: {
        role: "FACULTY",
        assignedSectionIds: ["sec-blr-a", "sec-pun-a"],
        reason: "Covering Pune lab batch",
      },
    });
    expect(userPatchRes.statusCode).toBe(200);
    expect(db.facultySections.filter((fs) => fs.facultyId === "fac-blr")).toHaveLength(2);

    // 4. Manage Quests & Check Audit Logs + System Health
    const questPatch = await app.inject({
      method: "PATCH",
      url: "/admin/quests/quest-rec",
      headers: adminHeaders,
      payload: {
        active: false,
        rewardXp: 75,
        reason: "Pause quest between modules",
      },
    });
    expect(questPatch.statusCode).toBe(200);
    expect(questPatch.json().quest.active).toBe(false);
    expect(questPatch.json().quest.rewardXp).toBe(75);

    const healthRes = await app.inject({
      method: "GET",
      url: "/admin/system-health",
      headers: adminHeaders,
    });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json().postgres.status).toBe("up");
    expect(healthRes.json().redis.status).toBe("up");
    expect(healthRes.json().counts.students).toBe(5);

    const refreshRes = await app.inject({
      method: "POST",
      url: "/admin/dashboards/refresh",
      headers: adminHeaders,
    });
    expect(refreshRes.statusCode).toBe(200);
    expect(refreshRes.json().refreshedAt).toBeTruthy();

    await app.close();
  });
});
