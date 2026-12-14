import fs from "node:fs";
import path from "node:path";
import type { PrismaClient, XpRule } from "@prisma/client";
import { DEFAULT_XP_RULES } from "@studyyatra/xp-engine";
import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import {
  createTestPrisma,
  InMemoryRateLimitStore,
  InMemorySessionStore,
  TEST_ENV,
} from "../test/inMemoryAuthHarness.js";
import {
  processQuestionGenerationJob,
  type QuestionGenEnqueuer,
} from "../workers/questionGenWorker.js";
import type { LlmProvider } from "./llmProvider.js";

function createQuizTestPrisma() {
  const base = createTestPrisma();
  const baseObj = base.prisma as unknown as Record<string, unknown>;

  const courses = [
    {
      id: "crs-py",
      code: "PY101",
      title: "Python Fundamentals",
      routeName: "Python Express",
      routeColor: "#FF9F1C",
    },
  ];
  const topics = [
    {
      id: "top-py-1",
      courseId: "crs-py",
      weekNumber: 1,
      stationCode: "PY-W01",
      title: "Variables & Types",
      description: "Primitives and arithmetic",
    },
  ];
  interface StoredQuestion {
    id: string;
    topicId: string;
    difficulty: "EASY" | "MEDIUM" | "HARD";
    language: "en" | "hi" | "hinglish";
    prompt: string;
    optionsJson: string[];
    correctOptionIndex: number;
    explanation: string;
    explanationHi: string | null;
    explanationHinglish: string | null;
    status: "DRAFT" | "APPROVED" | "REJECTED";
    source: "MANUAL" | "AI";
    aiOriginalJson: unknown;
    acceptedWithoutEdits: boolean | null;
    rejectionReason: string | null;
    createdById: string | null;
    reviewedById: string | null;
    reviewedAt: Date | null;
    createdAt: Date;
  }
  const questions: StoredQuestion[] = [];
  const attempts: {
    id: string;
    userId: string;
    courseId: string;
    quizDate: Date;
    questionCount: number;
    questionIdsJson: string[];
    correctCount: number;
    startedAt: Date;
    completedAt: Date | null;
    flaggedReason: string | null;
  }[] = [];
  const answers: {
    id: string;
    attemptId: string;
    questionId: string;
    userId: string;
    selectedIndex: number;
    isCorrect: boolean;
    responseTimeMs: number;
    copyPasteDetected: boolean;
    answeredAt: Date;
  }[] = [];
  const revisionItems: {
    id: string;
    userId: string;
    questionId: string;
    box: number;
    intervalDays: number;
    nextReviewAt: Date;
    lastReviewedAt: Date | null;
    lastWrongAt: Date | null;
  }[] = [];
  const xpRules: XpRule[] = DEFAULT_XP_RULES.map((r) => ({
    key: r.key,
    label: r.label,
    amount: r.amount,
    formula: r.formula,
    dailyCap: r.dailyCap,
    perSourceUnique: r.perSourceUnique,
    enabled: r.enabled,
    updatedById: "adm-1",
    updatedAt: new Date(),
  }));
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

  const attachTopic = (q: StoredQuestion) => {
    const t = topics.find((tp) => tp.id === q.topicId)!;
    const c = courses.find((cr) => cr.id === t.courseId)!;
    return {
      ...q,
      topic: {
        ...t,
        course: { id: c.id, code: c.code, title: c.title },
      },
    };
  };

  Object.assign(baseObj, {
    xpRule: {
      findMany: async () => xpRules,
    },
    xpEvent: {
      findUnique: async ({
        where,
      }: {
        where: {
          userId_ruleKey_sourceType_sourceId?: {
            userId: string;
            ruleKey: string;
            sourceType: string;
            sourceId: string;
          };
        };
      }) => {
        const k = where.userId_ruleKey_sourceType_sourceId;
        if (!k) return null;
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
      aggregate: async ({ where }: { where: { userId: string; status: "ACTIVE" | "VOIDED" } }) => ({
        _sum: {
          amount: xpEvents
            .filter((e) => e.userId === where.userId && e.status === where.status)
            .reduce((s, e) => s + e.amount, 0),
        },
      }),
      groupBy: async () => [],
      create: async ({ data }: { data: (typeof xpEvents)[number] }) => {
        const dup = xpEvents.find(
          (e) =>
            e.userId === data.userId &&
            e.ruleKey === data.ruleKey &&
            e.sourceType === data.sourceType &&
            e.sourceId === data.sourceId,
        );
        if (dup) throw new Error("Duplicate XP event");
        const row = {
          ...data,
          id: `xpe-${xpEvents.length + 1}`,
          createdAt: data.createdAt ?? new Date(),
        };
        xpEvents.push(row);
        return row;
      },
    },
    course: {
      findMany: async () =>
        courses.map((c) => ({
          ...c,
          topics: topics.filter((t) => t.courseId === c.id),
        })),
      findFirst: async () => courses[0] ?? null,
      findUnique: async ({ where }: { where: { id: string } }) =>
        courses.find((c) => c.id === where.id) ?? null,
    },
    topic: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const t = topics.find((tp) => tp.id === where.id);
        if (!t) return null;
        const c = courses.find((cr) => cr.id === t.courseId)!;
        return { ...t, course: c };
      },
    },
    question: {
      create: async ({
        data,
      }: {
        data: Partial<StoredQuestion> & { topicId: string; prompt: string };
      }) => {
        const row: StoredQuestion = {
          id: `q-${questions.length + 1}`,
          topicId: data.topicId,
          difficulty: data.difficulty ?? "MEDIUM",
          language: data.language ?? "en",
          prompt: data.prompt,
          optionsJson: (data.optionsJson as string[]) ?? [],
          correctOptionIndex: data.correctOptionIndex ?? 0,
          explanation: data.explanation ?? "",
          explanationHi: data.explanationHi ?? null,
          explanationHinglish: data.explanationHinglish ?? null,
          status: data.status ?? "DRAFT",
          source: data.source ?? "MANUAL",
          aiOriginalJson: data.aiOriginalJson ?? null,
          acceptedWithoutEdits: data.acceptedWithoutEdits ?? null,
          rejectionReason: data.rejectionReason ?? null,
          createdById: data.createdById ?? null,
          reviewedById: data.reviewedById ?? null,
          reviewedAt: data.reviewedAt ?? null,
          createdAt: new Date(),
        };
        questions.push(row);
        return row;
      },
      createMany: async ({ data }: { data: Partial<StoredQuestion>[] }) => {
        for (const item of data) {
          await (baseObj.question as { create: (a: { data: unknown }) => Promise<unknown> }).create(
            {
              data: item,
            },
          );
        }
        return { count: data.length };
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const q = questions.find((row) => row.id === where.id);
        return q ? attachTopic(q) : null;
      },
      findMany: async ({
        where,
      }: {
        where?: {
          status?: string | { in: string[] };
          source?: string;
          topic?: { courseId: string; weekNumber: { lte: number } };
        };
      }) => {
        return questions
          .filter((q) => {
            if (where?.status) {
              if (typeof where.status === "string" && q.status !== where.status) return false;
              if (typeof where.status === "object" && !where.status.in.includes(q.status))
                return false;
            }
            if (where?.source && q.source !== where.source) return false;
            if (where?.topic) {
              const t = topics.find((tp) => tp.id === q.topicId);
              if (
                !t ||
                t.courseId !== where.topic.courseId ||
                t.weekNumber > where.topic.weekNumber.lte
              ) {
                return false;
              }
            }
            return true;
          })
          .map(attachTopic);
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<StoredQuestion> }) => {
        const idx = questions.findIndex((q) => q.id === where.id);
        if (idx < 0 || !questions[idx]) throw new Error("Not found");
        questions[idx] = { ...questions[idx], ...data };
        return questions[idx];
      },
    },
    quizAttempt: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; userId_quizDate?: { userId: string; quizDate: Date } };
      }) => {
        const a = where.id
          ? attempts.find((row) => row.id === where.id)
          : attempts.find(
              (row) =>
                row.userId === where.userId_quizDate?.userId &&
                row.quizDate.getTime() === where.userId_quizDate.quizDate.getTime(),
            );
        if (!a) return null;
        return {
          ...a,
          answers: answers.filter((ans) => ans.attemptId === a.id),
        };
      },
      create: async ({ data }: { data: (typeof attempts)[number] }) => {
        const dup = attempts.find(
          (row) => row.userId === data.userId && row.quizDate.getTime() === data.quizDate.getTime(),
        );
        if (dup) throw new Error("Duplicate attempt");
        const created = {
          ...data,
          id: `att-${attempts.length + 1}`,
          startedAt: new Date(),
          completedAt: null,
          flaggedReason: null,
        };
        attempts.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof attempts)[number]>;
      }) => {
        const idx = attempts.findIndex((a) => a.id === where.id);
        if (idx >= 0 && attempts[idx]) {
          attempts[idx] = { ...attempts[idx], ...data };
        }
        return attempts[idx];
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; completedAt: null };
        data: Partial<(typeof attempts)[number]>;
      }) => {
        const idx = attempts.findIndex(
          (a) => a.id === where.id && a.completedAt === where.completedAt,
        );
        if (idx < 0 || !attempts[idx]) return { count: 0 };
        attempts[idx] = { ...attempts[idx], ...data };
        return { count: 1 };
      },
    },
    quizAnswer: {
      findMany: async ({ where }: { where: { userId: string; isCorrect?: boolean } }) =>
        answers
          .filter(
            (a) =>
              a.userId === where.userId &&
              (where.isCorrect === undefined || a.isCorrect === where.isCorrect),
          )
          .map((a) => ({
            ...a,
            question: attachTopic(questions.find((q) => q.id === a.questionId)!),
          })),
      findFirst: async ({ where }: { where: { userId: string; questionId: string } }) =>
        answers.find((a) => a.userId === where.userId && a.questionId === where.questionId) ?? null,
      create: async ({ data }: { data: Omit<(typeof answers)[number], "id"> }) => {
        const dup = answers.find(
          (a) => a.attemptId === data.attemptId && a.questionId === data.questionId,
        );
        if (dup) throw new Error("Duplicate answer");
        const row = { ...data, id: `ans-${answers.length + 1}` };
        answers.push(row);
        return row;
      },
    },
    revisionItem: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        revisionItems
          .filter((r) => r.userId === where.userId)
          .map((r) => ({
            ...r,
            question: attachTopic(questions.find((q) => q.id === r.questionId)!),
          })),
      findUnique: async ({
        where,
      }: {
        where: { userId_questionId: { userId: string; questionId: string } };
      }) => {
        const item = revisionItems.find(
          (r) =>
            r.userId === where.userId_questionId.userId &&
            r.questionId === where.userId_questionId.questionId,
        );
        if (!item) return null;
        return {
          ...item,
          question: attachTopic(questions.find((q) => q.id === item.questionId)!),
        };
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId_questionId: { userId: string; questionId: string } };
        create: Omit<(typeof revisionItems)[number], "id" | "lastReviewedAt" | "lastWrongAt"> & {
          lastWrongAt?: Date;
        };
        update: Partial<(typeof revisionItems)[number]>;
      }) => {
        const idx = revisionItems.findIndex(
          (r) =>
            r.userId === where.userId_questionId.userId &&
            r.questionId === where.userId_questionId.questionId,
        );
        if (idx >= 0 && revisionItems[idx]) {
          revisionItems[idx] = { ...revisionItems[idx], ...update };
          return revisionItems[idx];
        }
        const created = {
          id: `rev-${revisionItems.length + 1}`,
          lastReviewedAt: null,
          lastWrongAt: create.lastWrongAt ?? null,
          ...create,
        };
        revisionItems.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof revisionItems)[number]>;
      }) => {
        const idx = revisionItems.findIndex((r) => r.id === where.id);
        if (idx >= 0 && revisionItems[idx]) {
          revisionItems[idx] = { ...revisionItems[idx], ...data };
        }
        return revisionItems[idx];
      },
    },
  });

  baseObj.$transaction = async <T>(fn: (tx: typeof baseObj) => Promise<T>): Promise<T> =>
    fn(baseObj);

  return {
    ...base,
    prisma: baseObj as unknown as PrismaClient,
    questions,
    attempts,
    answers,
    revisionItems,
    xpEvents,
  };
}

describe("Quiz System: Upload, AI Approval, Daily Quiz, Anti-Leak, Concurrency & Spaced Repetition", () => {
  it("validates CSV uploads with row-level error reports, imports valid banks, and runs AI generation + acceptance rate tracking", async () => {
    const { prisma, users, questions } = createQuizTestPrisma();
    const sessions = new InMemorySessionStore();
    users.push(
      {
        id: "fac-1",
        email: "fac@msot.studyyatra.in",
        name: "Prof. Kulkarni",
        role: "FACULTY",
        passwordHash: null,
        emailVerifiedAt: new Date(),
        googleSub: null,
        onboardingCompleted: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        campusId: "camp-blr",
        sectionId: null,
        isAnonymous: false,
        displayAlias: "Kulkarni",
        lastActiveAt: new Date(),
      },
      {
        id: "stu-1",
        email: "stu@msot.studyyatra.in",
        name: "Aarav",
        role: "STUDENT",
        passwordHash: null,
        emailVerifiedAt: new Date(),
        googleSub: null,
        onboardingCompleted: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        campusId: "camp-blr",
        sectionId: "sec-blr-a",
        isAnonymous: false,
        displayAlias: "Aarav",
        lastActiveAt: new Date(),
      },
    );

    const facSess = await sessions.createSession("fac-1", "FACULTY");
    const stuSess = await sessions.createSession("stu-1", "STUDENT");

    const queuedJobs: unknown[] = [];
    const enqueuer: QuestionGenEnqueuer = {
      enqueue: async (data) => {
        queuedJobs.push(data);
        return { jobId: "job-1" };
      },
    };

    const app = await buildApp({
      env: TEST_ENV,
      prisma,
      sessions,
      rateLimiter: new InMemoryRateLimitStore(),
      questionGenEnqueuer: enqueuer,
      enableLogger: false,
      probes: {
        checkPostgres: async () => ({ status: "up", latencyMs: 1 }),
        checkRedis: async () => ({ status: "up", latencyMs: 1 }),
      },
    });

    // Student cannot upload or trigger AI generation
    const stuForbidden = await app.inject({
      method: "POST",
      url: "/faculty/questions/upload",
      headers: {
        cookie: `sy_session=${stuSess.sessionId}; sy_csrf=${stuSess.data.csrfToken}`,
        "x-csrf-token": stuSess.data.csrfToken,
      },
      payload: { format: "csv", content: "bad" },
    });
    expect(stuForbidden.statusCode).toBe(403);

    // Invalid CSV produces row-level error report
    const badCsv = [
      "courseCode,weekNumber,difficulty,language,prompt,optionA,optionB,optionC,optionD,correctOptionIndex,explanation",
      'PY101,1,EASY,en,"Valid question prompt here?",A,B,C,D,9,"Too large index"',
      'NOPE99,1,EASY,en,"Short",A,B,C,D,0,"Bad"',
    ].join("\n");

    const badUpload = await app.inject({
      method: "POST",
      url: "/faculty/questions/upload",
      headers: {
        cookie: `sy_session=${facSess.sessionId}; sy_csrf=${facSess.data.csrfToken}`,
        "x-csrf-token": facSess.data.csrfToken,
      },
      payload: { format: "csv", content: badCsv, publishImmediately: true },
    });
    expect(badUpload.statusCode).toBe(400);
    const badBody = badUpload.json() as {
      error: { code: string; details: { errors: { rowNumber: number; field: string }[] } };
    };
    expect(badBody.error.code).toBe("VALIDATION_ERROR");
    expect(badBody.error.details.errors.some((e) => e.rowNumber === 2)).toBe(true);
    expect(badBody.error.details.errors.some((e) => e.rowNumber === 3)).toBe(true);

    // Valid CSV imports cleanly
    const goodCsv = [
      "courseCode,weekNumber,difficulty,language,prompt,optionA,optionB,optionC,optionD,correctOptionIndex,explanation,explanationHi,explanationHinglish",
      'PY101,1,EASY,en,"What is 7 // 2 in Python 3?",3.5,3,4,Error,1,"Floor division returns 3.","फ्लोर डिवीज़न 3 देता है।","Floor division 3 deta hai."',
    ].join("\n");

    const goodUpload = await app.inject({
      method: "POST",
      url: "/faculty/questions/upload",
      headers: {
        cookie: `sy_session=${facSess.sessionId}; sy_csrf=${facSess.data.csrfToken}`,
        "x-csrf-token": facSess.data.csrfToken,
      },
      payload: { format: "csv", content: goodCsv, publishImmediately: true },
    });
    expect(goodUpload.statusCode).toBe(201);
    expect((goodUpload.json() as { insertedCount: number }).insertedCount).toBe(1);

    // AI generation enqueue + BullMQ worker execution + approval metrics
    const genRes = await app.inject({
      method: "POST",
      url: "/faculty/questions/generate",
      headers: {
        cookie: `sy_session=${facSess.sessionId}; sy_csrf=${facSess.data.csrfToken}`,
        "x-csrf-token": facSess.data.csrfToken,
      },
      payload: { topicId: "top-py-1", difficulty: "MEDIUM", language: "en", count: 3 },
    });
    expect(genRes.statusCode).toBe(202);
    expect(queuedJobs).toHaveLength(1);

    const testLlm: LlmProvider = {
      providerName: "test-llm",
      generateSyllabusQuestions: async () => [
        {
          prompt: "AI question 1: What is type(42) in Python?",
          options: ["int", "float", "str", "bool"],
          correctOptionIndex: 0,
          explanation: "42 is an integer literal.",
        },
        {
          prompt: "AI question 2: What is type(4.2) in Python?",
          options: ["int", "float", "str", "bool"],
          correctOptionIndex: 1,
          explanation: "4.2 is a float literal.",
        },
        {
          prompt: "AI question 3: Off-topic question to reject?",
          options: ["A", "B", "C", "D"],
          correctOptionIndex: 0,
          explanation: "Rejected in review.",
        },
      ],
    };

    const workerOut = await processQuestionGenerationJob(prisma, testLlm, {
      topicId: "top-py-1",
      difficulty: "MEDIUM",
      language: "en",
      count: 3,
      requestedById: "fac-1",
    });
    expect(workerOut.createdQuestionIds).toHaveLength(3);

    const aiIds = workerOut.createdQuestionIds;
    // Approve #1 without edits
    await app.inject({
      method: "POST",
      url: `/faculty/questions/${aiIds[0]}/review`,
      headers: {
        cookie: `sy_session=${facSess.sessionId}; sy_csrf=${facSess.data.csrfToken}`,
        "x-csrf-token": facSess.data.csrfToken,
      },
      payload: { action: "APPROVE" },
    });
    // Edit & approve #2
    await app.inject({
      method: "POST",
      url: `/faculty/questions/${aiIds[1]}/review`,
      headers: {
        cookie: `sy_session=${facSess.sessionId}; sy_csrf=${facSess.data.csrfToken}`,
        "x-csrf-token": facSess.data.csrfToken,
      },
      payload: {
        action: "EDIT_AND_APPROVE",
        prompt: "AI question 2 (edited): What is type(4.2)?",
      },
    });
    // Reject #3 with reason
    await app.inject({
      method: "POST",
      url: `/faculty/questions/${aiIds[2]}/review`,
      headers: {
        cookie: `sy_session=${facSess.sessionId}; sy_csrf=${facSess.data.csrfToken}`,
        "x-csrf-token": facSess.data.csrfToken,
      },
      payload: { action: "REJECT", rejectionReason: "Outside current week scope" },
    });

    const queueRes = await app.inject({
      method: "GET",
      url: "/faculty/questions/review-queue",
      headers: { cookie: `sy_session=${facSess.sessionId}` },
    });
    expect(queueRes.statusCode).toBe(200);
    const metrics = (
      queueRes.json() as {
        metrics: {
          totalReviewedAi: number;
          approvedWithoutEdits: number;
          approvedWithEdits: number;
          rejectedAi: number;
          acceptanceWithoutEditsRate: number;
        };
      }
    ).metrics;
    expect(metrics.totalReviewedAi).toBe(3);
    expect(metrics.approvedWithoutEdits).toBe(1);
    expect(metrics.approvedWithEdits).toBe(1);
    expect(metrics.rejectedAi).toBe(1);
    expect(metrics.acceptanceWithoutEditsRate).toBe(33.3);
    expect(questions.some((q) => q.status === "REJECTED")).toBe(true);

    await app.close();
  });

  it("serves only APPROVED questions, never leaks answers, enforces once-per-day + concurrency idempotency, awards 15+5*correct, and updates Revise Later queue", async () => {
    const { prisma, users, questions, xpEvents, revisionItems } = createQuizTestPrisma();
    const sessions = new InMemorySessionStore();

    users.push({
      id: "stu-quiz",
      email: "quizzer@msot.studyyatra.in",
      name: "Sneha Nair",
      role: "STUDENT",
      passwordHash: null,
      emailVerifiedAt: new Date(),
      googleSub: null,
      onboardingCompleted: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      campusId: "camp-blr",
      sectionId: "sec-blr-a",
      isAnonymous: false,
      displayAlias: "Sneha Express",
      lastActiveAt: new Date(),
    });
    const stuSess = await sessions.createSession("stu-quiz", "STUDENT");

    // Seed 3 APPROVED + 1 DRAFT + 1 REJECTED questions
    const now = new Date();
    for (let i = 1; i <= 3; i++) {
      questions.push({
        id: `q-app-${i}`,
        topicId: "top-py-1",
        difficulty: i === 1 ? "EASY" : "MEDIUM",
        language: "en",
        prompt: `Approved Python question ${i}?`,
        optionsJson: ["Wrong", "Right", "Nope", "Skip"],
        correctOptionIndex: 1,
        explanation: `English explanation ${i}`,
        explanationHi: `Hindi explanation ${i}`,
        explanationHinglish: `Hinglish explanation ${i}`,
        status: "APPROVED",
        source: "MANUAL",
        aiOriginalJson: null,
        acceptedWithoutEdits: null,
        rejectionReason: null,
        createdById: "fac-1",
        reviewedById: "fac-1",
        reviewedAt: now,
        createdAt: now,
      });
    }
    questions.push(
      {
        id: "q-draft-secret",
        topicId: "top-py-1",
        difficulty: "EASY",
        language: "en",
        prompt: "UNAPPROVED DRAFT QUESTION?",
        optionsJson: ["A", "B", "C", "D"],
        correctOptionIndex: 0,
        explanation: "Draft only",
        explanationHi: null,
        explanationHinglish: null,
        status: "DRAFT",
        source: "AI",
        aiOriginalJson: null,
        acceptedWithoutEdits: null,
        rejectionReason: null,
        createdById: "fac-1",
        reviewedById: null,
        reviewedAt: null,
        createdAt: now,
      },
      {
        id: "q-rejected-secret",
        topicId: "top-py-1",
        difficulty: "EASY",
        language: "en",
        prompt: "REJECTED QUESTION?",
        optionsJson: ["A", "B", "C", "D"],
        correctOptionIndex: 0,
        explanation: "Rejected",
        explanationHi: null,
        explanationHinglish: null,
        status: "REJECTED",
        source: "AI",
        aiOriginalJson: null,
        acceptedWithoutEdits: false,
        rejectionReason: "Bad",
        createdById: "fac-1",
        reviewedById: "fac-1",
        reviewedAt: now,
        createdAt: now,
      },
    );

    const app = await buildApp({
      env: TEST_ENV,
      prisma,
      sessions,
      rateLimiter: new InMemoryRateLimitStore(),
      enableLogger: false,
      probes: {
        checkPostgres: async () => ({ status: "up", latencyMs: 1 }),
        checkRedis: async () => ({ status: "up", latencyMs: 1 }),
      },
    });

    const headers = {
      cookie: `sy_session=${stuSess.sessionId}; sy_csrf=${stuSess.data.csrfToken}`,
      "x-csrf-token": stuSess.data.csrfToken,
    };

    const startRes = await app.inject({
      method: "POST",
      url: "/quiz/daily/start",
      headers,
      payload: { courseId: "crs-py", weekNumber: 1 },
    });
    expect(startRes.statusCode).toBe(200);
    const startRaw = startRes.body;
    // Assert zero leakage of answers or unapproved questions
    expect(startRaw).not.toContain("correctOptionIndex");
    expect(startRaw).not.toContain("explanation");
    expect(startRaw).not.toContain("q-draft-secret");
    expect(startRaw).not.toContain("q-rejected-secret");

    const startBody = startRes.json() as {
      attemptId: string;
      totalQuestions: number;
      currentQuestion: { id: string };
    };
    expect(startBody.totalQuestions).toBe(3);

    // Out-of-order submission rejected
    const outOfOrder = await app.inject({
      method: "POST",
      url: `/quiz/daily/${startBody.attemptId}/answer`,
      headers,
      payload: {
        questionId: startBody.currentQuestion.id === "q-app-1" ? "q-app-2" : "q-app-1",
        selectedIndex: 1,
        responseTimeMs: 4000,
      },
    });
    expect(outOfOrder.statusCode).toBe(400);

    // Answer Q1 CORRECTLY (1/1) -> nextQuestion must NOT leak answers
    const ans1 = await app.inject({
      method: "POST",
      url: `/quiz/daily/${startBody.attemptId}/answer`,
      headers,
      payload: {
        questionId: startBody.currentQuestion.id,
        selectedIndex: 1,
        responseTimeMs: 4500,
      },
    });
    expect(ans1.statusCode).toBe(200);
    const ans1Body = ans1.json() as {
      isCorrect: boolean;
      explanations: { en: string; hi: string; hinglish: string };
      nextQuestion: { id: string } & Record<string, unknown>;
    };
    expect(ans1Body.isCorrect).toBe(true);
    expect(ans1Body.explanations.hi).toContain("Hindi");
    expect(ans1Body.explanations.hinglish).toContain("Hinglish");
    expect(ans1Body.nextQuestion.correctOptionIndex).toBeUndefined();
    expect(ans1Body.nextQuestion.explanation).toBeUndefined();

    // Answer Q2 WRONGLY (1/2) -> automatically added to Revise Later queue!
    const ans2 = await app.inject({
      method: "POST",
      url: `/quiz/daily/${startBody.attemptId}/answer`,
      headers,
      payload: {
        questionId: ans1Body.nextQuestion.id,
        selectedIndex: 0,
        responseTimeMs: 5000,
      },
    });
    expect(ans2.statusCode).toBe(200);
    const ans2Body = ans2.json() as {
      isCorrect: boolean;
      nextQuestion: { id: string };
    };
    expect(ans2Body.isCorrect).toBe(false);
    expect(revisionItems).toHaveLength(1);

    // Two CONCURRENT submissions on final question Q3 (correct) -> awards XP EXACTLY ONCE (15 + 5*2 = 25)
    const [raceA, raceB] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/quiz/daily/${startBody.attemptId}/answer`,
        headers,
        payload: {
          questionId: ans2Body.nextQuestion.id,
          selectedIndex: 1,
          responseTimeMs: 3200,
        },
      }),
      app.inject({
        method: "POST",
        url: `/quiz/daily/${startBody.attemptId}/answer`,
        headers,
        payload: {
          questionId: ans2Body.nextQuestion.id,
          selectedIndex: 1,
          responseTimeMs: 3200,
        },
      }),
    ]);

    const statuses = [raceA.statusCode, raceB.statusCode].sort();
    expect(statuses).toEqual([200, 409]);
    const winner = raceA.statusCode === 200 ? raceA : raceB;
    const winnerBody = winner.json() as {
      completed: boolean;
      summary: { correctCount: number; totalQuestions: number; xpAwarded: number };
    };
    expect(winnerBody.completed).toBe(true);
    expect(winnerBody.summary.correctCount).toBe(2);
    expect(winnerBody.summary.xpAwarded).toBe(25); // 15 base + 5 * 2 correct
    expect(xpEvents).toHaveLength(1);

    // Second Daily Quiz attempt same day blocked (once per day)
    const secondAttempt = await app.inject({
      method: "POST",
      url: "/quiz/daily/start",
      headers,
      payload: { courseId: "crs-py", weekNumber: 1 },
    });
    expect(secondAttempt.statusCode).toBe(409);

    // Revise Later queue contains missed Q2 and advances box on correct practice
    const reviewRes = await app.inject({
      method: "GET",
      url: "/quiz/review",
      headers: { cookie: `sy_session=${stuSess.sessionId}` },
    });
    expect(reviewRes.statusCode).toBe(200);
    const reviewBody = reviewRes.json() as {
      wrongAnswers: { questionId: string }[];
      revisionQueue: { questionId: string; box: number; intervalDays: number }[];
    };
    expect(reviewBody.wrongAnswers).toHaveLength(1);
    expect(reviewBody.revisionQueue).toHaveLength(1);

    const practiceRes = await app.inject({
      method: "POST",
      url: `/quiz/review/${ans1Body.nextQuestion.id}/practice`,
      headers,
      payload: { selectedIndex: 1 },
    });
    expect(practiceRes.statusCode).toBe(200);
    expect((practiceRes.json() as { box: number; intervalDays: number }).box).toBe(2);
    expect((practiceRes.json() as { box: number; intervalDays: number }).intervalDays).toBe(3);

    await app.close();
  });

  it("includes 50+ valid approved questions in both sample quiz banks", () => {
    const pyPath = path.resolve(
      process.cwd(),
      "../../data/sample-quiz-banks/python-fundamentals.json",
    );
    const dsPath = path.resolve(process.cwd(), "../../data/sample-quiz-banks/data-structures.json");
    const pyBank = JSON.parse(fs.readFileSync(pyPath, "utf8")) as {
      courseCode: string;
      weekNumber: number;
      options: string[];
      correctOptionIndex: number;
      explanation: string;
      explanationHi?: string;
      explanationHinglish?: string;
    }[];
    const dsBank = JSON.parse(fs.readFileSync(dsPath, "utf8")) as typeof pyBank;

    expect(pyBank.length).toBeGreaterThanOrEqual(50);
    expect(dsBank.length).toBeGreaterThanOrEqual(50);
    for (const q of [...pyBank, ...dsBank]) {
      expect(q.weekNumber).toBeGreaterThanOrEqual(1);
      expect(q.weekNumber).toBeLessThanOrEqual(12);
      expect(q.correctOptionIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctOptionIndex).toBeLessThan(q.options.length);
      expect(q.explanation.length).toBeGreaterThan(4);
      expect(q.explanationHi?.length).toBeGreaterThan(4);
      expect(q.explanationHinglish?.length).toBeGreaterThan(4);
    }
  });
});
