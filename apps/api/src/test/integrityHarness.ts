import { Prisma, type CodingPlatform, type PrismaClient, type XpRule } from "@prisma/client";
import { DEFAULT_XP_RULES } from "@studyyatra/xp-engine";
import {
  PlatformApiUnavailableError,
  type CodingPlatformClient,
} from "../services/codingVerificationService.js";

function makeUniqueError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint", {
    code: "P2002",
    clientVersion: "6.19.3",
  });
}

export class ControllableCodingPlatformClient implements CodingPlatformClient {
  public readonly bios = new Map<string, string>();
  public readonly solved = new Map<string, boolean>();
  public simulateOutage = false;

  public async fetchBioText(platform: CodingPlatform, handle: string): Promise<string> {
    if (this.simulateOutage) {
      throw new PlatformApiUnavailableError(`Simulated outage for ${platform}`);
    }
    return this.bios.get(`${platform}:${handle}`) ?? "";
  }

  public async verifyProblemSolved(
    platform: CodingPlatform,
    handle: string,
    externalProblemId: string,
  ): Promise<{ solved: boolean; submissionUrl?: string }> {
    if (this.simulateOutage) {
      throw new PlatformApiUnavailableError(`Simulated outage for ${platform}`);
    }
    const isSolved = this.solved.get(`${platform}:${handle}:${externalProblemId}`) === true;
    return isSolved
      ? {
          solved: true,
          submissionUrl: `https://verified.example.com/${platform.toLowerCase()}/${handle}/${externalProblemId}`,
        }
      : { solved: false };
  }
}

export function createIntegrityPrismaDouble() {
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

  const courses = new Map<
    string,
    { id: string; code: string; title: string; routeName: string; routeColor: string }
  >();
  const topics = new Map<
    string,
    { id: string; courseId: string; weekNumber: number; stationCode: string; title: string }
  >();
  const questions: {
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
  }[] = [];

  const quizAttempts: {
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

  const quizAnswers: {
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
    voidReason: string | null;
    voidedById: string | null;
    voidedAt: Date | null;
    createdAt: Date;
    metadata?: unknown;
  }[] = [];

  const codingProfiles: {
    id: string;
    userId: string;
    platform: CodingPlatform;
    handle: string;
    verificationToken: string;
    verifiedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }[] = [];

  const codingSubmissions: {
    id: string;
    userId: string;
    platform: CodingPlatform;
    externalProblemId: string;
    problemTitle: string;
    difficulty: "EASY" | "MEDIUM" | "HARD";
    submissionUrl: string | null;
    verified: boolean;
    submittedAt: Date;
  }[] = [];

  const codeAnswerSubmissions: {
    id: string;
    userId: string;
    questionKey: string;
    rawText: string;
    similarityFlagged: boolean;
    createdAt: Date;
  }[] = [];

  const integrityFlags: {
    id: string;
    flagType: string;
    severity: string;
    status: string;
    userId: string | null;
    relatedUserIdsJson: unknown;
    targetEntityType: string;
    targetEntityId: string;
    similarityScore: number | null;
    zScore: number | null;
    localDateKey: string | null;
    summary: string;
    evidenceJson: unknown;
    reviewedById: string | null;
    resolutionNote: string | null;
    createdAt: Date;
    resolvedAt: Date | null;
  }[] = [];

  const auditLogs: {
    id: string;
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string;
    reason: string | null;
    metadata: unknown;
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

  const db: Record<string, unknown> = {
    xpRule: { findMany: async () => Array.from(rules.values()) },
    course: {
      findFirst: async () => Array.from(courses.values())[0] ?? null,
      findUnique: async ({ where }: { where: { id: string } }) => courses.get(where.id) ?? null,
      findMany: async () =>
        Array.from(courses.values()).map((c) => ({
          ...c,
          topics: Array.from(topics.values()).filter((t) => t.courseId === c.id),
        })),
    },
    topic: {
      findMany: async () => Array.from(topics.values()),
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
      findMany: async () => Array.from(users.values()),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = users.get(where.id);
        if (!u) throw new Error("User not found");
        const updated = { ...u, ...data };
        users.set(where.id, updated);
        return updated;
      },
    },
    question: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const q = questions.find((row) => row.id === where.id);
        if (!q) return null;
        return { ...q, topic: topics.get(q.topicId)! };
      },
      findMany: async ({
        where,
      }: {
        where?: { id?: { in: string[] }; status?: string; topicId?: { in: string[] } };
      } = {}) =>
        questions
          .filter((q) => {
            if (where?.status && q.status !== where.status) return false;
            if (where?.id?.in && !where.id.in.includes(q.id)) return false;
            if (where?.topicId?.in && !where.topicId.in.includes(q.topicId)) return false;
            return true;
          })
          .map((q) => ({ ...q, topic: topics.get(q.topicId)! })),
    },
    quizAttempt: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; userId_quizDate?: { userId: string; quizDate: Date } };
      }) => {
        const match = quizAttempts.find((a) =>
          where.id
            ? a.id === where.id
            : a.userId === where.userId_quizDate?.userId &&
              a.quizDate.toISOString().slice(0, 10) ===
                where.userId_quizDate.quizDate.toISOString().slice(0, 10),
        );
        if (!match) return null;
        return {
          ...match,
          answers: quizAnswers.filter((ans) => ans.attemptId === match.id),
        };
      },
      create: async ({ data }: { data: (typeof quizAttempts)[number] }) => {
        const dup = quizAttempts.some(
          (a) =>
            a.userId === data.userId &&
            a.quizDate.toISOString().slice(0, 10) === data.quizDate.toISOString().slice(0, 10),
        );
        if (dup) throw makeUniqueError();
        const row = {
          ...data,
          id: `qa-${quizAttempts.length + 1}`,
          correctCount: 0,
          startedAt: new Date(),
          completedAt: null,
          flaggedReason: null,
        };
        quizAttempts.push(row);
        return { ...row, answers: [] };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof quizAttempts)[number]>;
      }) => {
        const row = quizAttempts.find((a) => a.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; completedAt: null };
        data: Partial<(typeof quizAttempts)[number]>;
      }) => {
        const row = quizAttempts.find((a) => a.id === where.id && a.completedAt === null);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    quizAnswer: {
      create: async ({ data }: { data: (typeof quizAnswers)[number] }) => {
        const dup = quizAnswers.some(
          (a) => a.attemptId === data.attemptId && a.questionId === data.questionId,
        );
        if (dup) throw makeUniqueError();
        const row = { ...data, id: `qans-${quizAnswers.length + 1}` };
        quizAnswers.push(row);
        return row;
      },
      findMany: async ({
        where,
      }: {
        where?: { userId?: string; isCorrect?: boolean; questionId?: string };
      } = {}) =>
        quizAnswers
          .filter(
            (a) =>
              (!where?.userId || a.userId === where.userId) &&
              (where?.isCorrect === undefined || a.isCorrect === where.isCorrect) &&
              (!where?.questionId || a.questionId === where.questionId),
          )
          .sort((a, b) => a.answeredAt.getTime() - b.answeredAt.getTime()),
    },
    revisionItem: {
      upsert: async () => ({}),
    },
    xpEvent: {
      findUnique: async ({
        where,
      }: {
        where: {
          id?: string;
          userId_ruleKey_sourceType_sourceId?: {
            userId: string;
            ruleKey: string;
            sourceType: string;
            sourceId: string;
          };
        };
      }) => {
        if (where.id) return xpEvents.find((e) => e.id === where.id) ?? null;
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
      findMany: async ({
        where,
      }: {
        where?: {
          userId?: string;
          status?: "ACTIVE" | "VOIDED";
          createdAt?: { gte: Date; lte: Date };
        };
      } = {}) =>
        xpEvents
          .filter((e) => {
            if (where?.userId && e.userId !== where.userId) return false;
            if (where?.status && e.status !== where.status) return false;
            if (
              where?.createdAt &&
              (e.createdAt < where.createdAt.gte || e.createdAt > where.createdAt.lte)
            ) {
              return false;
            }
            return true;
          })
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      count: async ({
        where,
      }: {
        where: {
          userId: string;
          ruleKey?: string;
          status: "ACTIVE" | "VOIDED";
          createdAt?: { gte: Date; lt: Date };
        };
      }) =>
        xpEvents.filter(
          (e) =>
            e.userId === where.userId &&
            (!where.ruleKey || e.ruleKey === where.ruleKey) &&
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
        const dup = xpEvents.some(
          (e) =>
            e.userId === data.userId &&
            e.ruleKey === data.ruleKey &&
            e.sourceType === data.sourceType &&
            e.sourceId === data.sourceId,
        );
        if (dup) throw makeUniqueError();
        const row = {
          ...data,
          id: `xp-${xpEvents.length + 1}`,
          voidReason: null,
          voidedById: null,
          voidedAt: null,
          createdAt: data.createdAt ?? new Date(),
        };
        xpEvents.push(row);
        return row;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof xpEvents)[number]>;
      }) => {
        const row = xpEvents.find((e) => e.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
    },
    codingProfile: {
      findUnique: async ({
        where,
      }: {
        where: {
          userId_platform?: { userId: string; platform: CodingPlatform };
          platform_handle?: { platform: CodingPlatform; handle: string };
        };
      }) =>
        codingProfiles.find((p) =>
          where.userId_platform
            ? p.userId === where.userId_platform.userId &&
              p.platform === where.userId_platform.platform
            : p.platform === where.platform_handle?.platform &&
              p.handle === where.platform_handle?.handle,
        ) ?? null,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId_platform: { userId: string; platform: CodingPlatform } };
        create: (typeof codingProfiles)[number];
        update: Partial<(typeof codingProfiles)[number]>;
      }) => {
        const idx = codingProfiles.findIndex(
          (p) =>
            p.userId === where.userId_platform.userId &&
            p.platform === where.userId_platform.platform,
        );
        if (idx >= 0 && codingProfiles[idx]) {
          codingProfiles[idx] = { ...codingProfiles[idx], ...update, updatedAt: new Date() };
          return codingProfiles[idx];
        }
        const row = {
          ...create,
          id: `cp-${codingProfiles.length + 1}`,
          verifiedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        codingProfiles.push(row);
        return row;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof codingProfiles)[number]>;
      }) => {
        const row = codingProfiles.find((p) => p.id === where.id)!;
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      },
    },
    codingSubmission: {
      findUnique: async ({
        where,
      }: {
        where: {
          id?: string;
          userId_platform_externalProblemId?: {
            userId: string;
            platform: CodingPlatform;
            externalProblemId: string;
          };
        };
      }) =>
        codingSubmissions.find((s) =>
          where.id
            ? s.id === where.id
            : s.userId === where.userId_platform_externalProblemId?.userId &&
              s.platform === where.userId_platform_externalProblemId?.platform &&
              s.externalProblemId === where.userId_platform_externalProblemId?.externalProblemId,
        ) ?? null,
      findMany: async ({
        where,
      }: {
        where?: { verified?: boolean };
      } = {}) =>
        codingSubmissions
          .filter((s) => where?.verified === undefined || s.verified === where.verified)
          .map((s) => ({ ...s, user: users.get(s.userId)! })),
      create: async ({ data }: { data: (typeof codingSubmissions)[number] }) => {
        const dup = codingSubmissions.some(
          (s) =>
            s.userId === data.userId &&
            s.platform === data.platform &&
            s.externalProblemId === data.externalProblemId,
        );
        if (dup) throw makeUniqueError();
        const row = {
          ...data,
          submissionUrl: data.submissionUrl ?? null,
          id: `cs-${codingSubmissions.length + 1}`,
        };
        codingSubmissions.push(row);
        return row;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof codingSubmissions)[number]>;
      }) => {
        const row = codingSubmissions.find((s) => s.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
    },
    codeAnswerSubmission: {
      findMany: async ({ where }: { where: { questionKey: string; userId?: { not: string } } }) =>
        codeAnswerSubmissions.filter(
          (c) =>
            c.questionKey === where.questionKey &&
            (!where.userId?.not || c.userId !== where.userId.not),
        ),
      create: async ({ data }: { data: (typeof codeAnswerSubmissions)[number] }) => {
        const row = {
          ...data,
          id: `ca-${codeAnswerSubmissions.length + 1}`,
          createdAt: new Date(),
        };
        codeAnswerSubmissions.push(row);
        return row;
      },
    },
    integrityFlag: {
      findFirst: async ({
        where,
      }: {
        where: { userId?: string; flagType?: string; localDateKey?: string };
      }) =>
        integrityFlags.find(
          (f) =>
            (!where.userId || f.userId === where.userId) &&
            (!where.flagType || f.flagType === where.flagType) &&
            (!where.localDateKey || f.localDateKey === where.localDateKey),
        ) ?? null,
      findMany: async () =>
        [...integrityFlags]
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((f) => ({
            ...f,
            user: f.userId ? (users.get(f.userId) ?? null) : null,
          })),
      create: async ({ data }: { data: (typeof integrityFlags)[number] }) => {
        const row = {
          id: `if-${integrityFlags.length + 1}`,
          userId: null,
          relatedUserIdsJson: null,
          similarityScore: null,
          zScore: null,
          localDateKey: null,
          evidenceJson: null,
          reviewedById: null,
          resolutionNote: null,
          createdAt: new Date(),
          resolvedAt: null,
          ...data,
        };
        integrityFlags.push(row);
        return row;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof integrityFlags)[number]>;
      }) => {
        const row = integrityFlags.find((f) => f.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
    },
    auditLog: {
      findMany: async () =>
        [...auditLogs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      create: async ({ data }: { data: (typeof auditLogs)[number] }) => {
        const row = {
          id: `aud-${auditLogs.length + 1}`,
          actorId: data.actorId ?? null,
          action: data.action,
          entityType: data.entityType,
          entityId: data.entityId,
          reason: data.reason ?? null,
          metadata: data.metadata ?? null,
          createdAt: new Date(),
        };
        auditLogs.push(row);
        return row;
      },
    },
    notification: {
      findFirst: async () => null,
      findMany: async ({ where }: { where: { userId: string } }) =>
        notifications.filter((n) => n.userId === where.userId),
      count: async () => 0,
      create: async ({ data }: { data: (typeof notifications)[number] }) => {
        const row = {
          ...data,
          id: `nt-${notifications.length + 1}`,
          channel: data.channel ?? "IN_APP",
          localDateKey: data.localDateKey ?? null,
          readAt: null,
          createdAt: new Date(),
        };
        notifications.push(row);
        return row;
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
    league: {
      findMany: async () => [],
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "lg-1",
        processedAt: null,
        createdAt: new Date(),
        ...data,
      }),
    },
    leagueMembership: {
      findMany: async () => [],
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "lm-1",
        joinedAt: new Date(),
        rank: null,
        movement: null,
        ...data,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "lm-1",
        ...data,
      }),
    },
    battle: { findMany: async () => [] },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn(db),
  };

  return {
    prisma: db as unknown as PrismaClient,
    users,
    courses,
    topics,
    questions,
    quizAttempts,
    quizAnswers,
    xpEvents,
    codingProfiles,
    codingSubmissions,
    codeAnswerSubmissions,
    integrityFlags,
    auditLogs,
    notifications,
    revisionItems,
  };
}
