import { Prisma, type PrismaClient, type XpRule } from "@prisma/client";
import { DEFAULT_XP_RULES } from "@studyyatra/xp-engine";

export function createDashboardTestPrismaDouble() {
  const campuses = new Map<string, { id: string; code: string; name: string; city: string }>();
  const sections = new Map<
    string,
    { id: string; campusId: string; code: string; name: string; cohortYear: number }
  >();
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
    }
  >();
  const facultySections: { id: string; facultyId: string; sectionId: string }[] = [];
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
    status: "DRAFT" | "APPROVED" | "REJECTED";
    source: "MANUAL" | "AI";
    createdAt: Date;
  }[] = [];
  const quizAttempts: {
    id: string;
    userId: string;
    courseId: string;
    quizDate: Date;
    questionCount: number;
    correctCount: number;
    completedAt: Date | null;
  }[] = [];
  const quizAnswers: {
    id: string;
    attemptId: string;
    questionId: string;
    userId: string;
    isCorrect: boolean;
    answeredAt: Date;
  }[] = [];
  const xpRules = new Map<string, XpRule>();
  for (const r of DEFAULT_XP_RULES) {
    xpRules.set(r.key, {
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
    metadata: unknown;
    createdAt: Date;
  }[] = [];
  const badges: {
    id: string;
    code: string;
    name: string;
    category: string;
    iconKey: string;
  }[] = [];
  const userBadges: { id: string; badgeId: string; userId: string }[] = [];
  const quests: {
    id: string;
    code: string;
    title: string;
    description: string;
    targetCount: number;
    rewardXp: number;
    active: boolean;
    courseId: string | null;
    topicId: string | null;
    badgeId: string | null;
  }[] = [];
  const questProgress: { id: string; questId: string; userId: string; completed: boolean }[] = [];
  const leagues: {
    id: string;
    weekStart: Date;
    weekEnd: Date;
    tier: number;
    zoneName: string;
    bracketNumber: number;
    campusGroup: string | null;
    processedAt: Date | null;
    memberCount: number;
  }[] = [];
  const battles: {
    id: string;
    title: string;
    battleType: string;
    status: string;
    problemType: string;
    ruleKey: string;
    startsAt: Date;
    endsAt: Date;
    finalizedAt: Date | null;
    teams: {
      id: string;
      teamKey: string;
      teamName: string;
      totalXp: number;
      participantCount: number;
      submissionCount: number;
    }[];
  }[] = [];
  const integrityFlags: {
    id: string;
    flagType: string;
    severity: string;
    status: string;
    userId: string | null;
    summary: string;
    similarityScore: number | null;
    zScore: number | null;
    createdAt: Date;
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
  const settings = new Map<string, { key: string; value: string; description: string | null }>();

  let enableMaterializedViewSql = false;

  const hydrateUser = (u: NonNullable<ReturnType<typeof users.get>>) => {
    const sec = u.sectionId ? sections.get(u.sectionId) : undefined;
    const camp = u.campusId ? campuses.get(u.campusId) : undefined;
    return {
      ...u,
      campus: camp ? { code: camp.code, name: camp.name } : null,
      section: sec
        ? {
            id: sec.id,
            code: sec.code,
            name: sec.name,
            campus: camp ? { code: camp.code } : { code: "MSOT" },
          }
        : null,
      facultySections: facultySections
        .filter((fs) => fs.facultyId === u.id)
        .map((fs) => ({ sectionId: fs.sectionId })),
    };
  };

  const prisma = {
    $transaction: async <T>(fn: (tx: PrismaClient) => Promise<T>) => fn(prisma),
    $executeRawUnsafe: async () => 0,
    $queryRaw: async (sql: Prisma.Sql) => {
      if (!enableMaterializedViewSql) {
        throw new Error("Simulated test harness: direct Prisma aggregation path");
      }
      const queryText = sql.strings.join(" ");
      const values = sql.values as string[];
      const targetSections = new Set(values.filter((v) => sections.has(v)));
      if (queryText.includes("mv_section_daily_activity")) {
        const buckets = new Map<
          string,
          {
            section_id: string;
            activity_date: string;
            users: Set<string>;
            quizzes: number;
            xp: number;
          }
        >();
        for (const ev of xpEvents) {
          if (ev.status !== "ACTIVE") continue;
          const u = users.get(ev.userId);
          if (!u || u.role !== "STUDENT" || !u.sectionId || !targetSections.has(u.sectionId))
            continue;
          const dk = ev.createdAt.toISOString().slice(0, 10);
          const key = `${u.sectionId}:${dk}`;
          const b = buckets.get(key) ?? {
            section_id: u.sectionId,
            activity_date: dk,
            users: new Set<string>(),
            quizzes: 0,
            xp: 0,
          };
          b.users.add(u.id);
          b.xp += ev.amount;
          buckets.set(key, b);
        }
        for (const qa of quizAttempts) {
          if (!qa.completedAt) continue;
          const u = users.get(qa.userId);
          if (!u || u.role !== "STUDENT" || !u.sectionId || !targetSections.has(u.sectionId))
            continue;
          const dk = qa.completedAt.toISOString().slice(0, 10);
          const key = `${u.sectionId}:${dk}`;
          const b = buckets.get(key) ?? {
            section_id: u.sectionId,
            activity_date: dk,
            users: new Set<string>(),
            quizzes: 0,
            xp: 0,
          };
          b.quizzes += 1;
          buckets.set(key, b);
        }
        return Array.from(buckets.values()).map((b) => ({
          section_id: b.section_id,
          activity_date: b.activity_date,
          active_student_count: b.users.size,
          quiz_completed_count: b.quizzes,
          total_active_xp: b.xp,
        }));
      }
      if (queryText.includes("mv_section_topic_accuracy")) {
        const stats = new Map<
          string,
          { topic_id: string; total_answers: number; correct_answers: number }
        >();
        for (const ans of quizAnswers) {
          const u = users.get(ans.userId);
          if (!u || u.role !== "STUDENT" || !u.sectionId || !targetSections.has(u.sectionId))
            continue;
          const q = questions.find((row) => row.id === ans.questionId);
          if (!q) continue;
          const curr = stats.get(q.topicId) ?? {
            topic_id: q.topicId,
            total_answers: 0,
            correct_answers: 0,
          };
          curr.total_answers += 1;
          if (ans.isCorrect) curr.correct_answers += 1;
          stats.set(q.topicId, curr);
        }
        return Array.from(stats.values());
      }
      if (queryText.includes("mv_student_xp_summary")) {
        const sevenAgo = Date.now() - 7 * 86_400_000;
        return Array.from(users.values())
          .filter((u) => u.role === "STUDENT" && u.sectionId && targetSections.has(u.sectionId))
          .map((u) => {
            const evs = xpEvents.filter((e) => e.userId === u.id && e.status === "ACTIVE");
            return {
              user_id: u.id,
              section_id: u.sectionId,
              total_xp: evs.reduce((s, e) => s + e.amount, 0),
              weekly_xp: evs
                .filter((e) => e.createdAt.getTime() >= sevenAgo)
                .reduce((s, e) => s + e.amount, 0),
              last_active_at: u.lastActiveAt,
            };
          });
      }
      return [];
    },
    platformSetting: {
      findUnique: async ({ where }: { where: { key: string } }) => settings.get(where.key) ?? null,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { key: string };
        create: { key: string; value: string; description?: string };
        update: { value: string; description?: string };
      }) => {
        const next = {
          key: where.key,
          value: update.value,
          description: create.description ?? null,
        };
        settings.set(where.key, next);
        return next;
      },
    },
    campus: {
      findMany: async () => Array.from(campuses.values()),
    },
    section: {
      findMany: async ({ where }: { where?: { id?: { in: string[] } } } = {}) =>
        Array.from(sections.values())
          .filter((s) => !where?.id?.in || where.id.in.includes(s.id))
          .map((s) => ({
            ...s,
            campus: { code: campuses.get(s.campusId)?.code ?? "MSOT" },
          })),
    },
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        const found = where.id
          ? users.get(where.id)
          : Array.from(users.values()).find((u) => u.email === where.email);
        return found ? hydrateUser(found) : null;
      },
      findMany: async ({
        where,
        take,
      }: {
        where?: {
          role?: string;
          sectionId?: { in?: string[]; equals?: string };
          OR?: Record<string, unknown>[];
        };
        take?: number;
      } = {}) => {
        let rows = Array.from(users.values());
        if (where?.role) rows = rows.filter((u) => u.role === where.role);
        if (where?.sectionId?.in) {
          rows = rows.filter((u) => u.sectionId && where.sectionId!.in!.includes(u.sectionId));
        }
        if (where?.OR) {
          const searchStr = JSON.stringify(where.OR);
          const m = /"contains":"([^"]+)"/.exec(searchStr);
          if (m?.[1]) {
            const q = m[1].toLowerCase();
            rows = rows.filter(
              (u) =>
                u.name.toLowerCase().includes(q) ||
                u.email.toLowerCase().includes(q) ||
                u.displayAlias.toLowerCase().includes(q),
            );
          }
        }
        if (take) rows = rows.slice(0, take);
        return rows.map(hydrateUser);
      },
      count: async ({ where }: { where?: { role?: string } } = {}) =>
        Array.from(users.values()).filter((u) => !where?.role || u.role === where.role).length,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = users.get(where.id)!;
        Object.assign(u, data, { updatedAt: new Date() });
        return hydrateUser(u);
      },
    },
    facultySection: {
      deleteMany: async ({ where }: { where: { facultyId: string } }) => {
        for (let i = facultySections.length - 1; i >= 0; i -= 1) {
          if (facultySections[i]?.facultyId === where.facultyId) {
            facultySections.splice(i, 1);
          }
        }
        return { count: 1 };
      },
      createMany: async ({ data }: { data: { facultyId: string; sectionId: string }[] }) => {
        for (const item of data) {
          facultySections.push({
            id: `fs-${facultySections.length + 1}`,
            facultyId: item.facultyId,
            sectionId: item.sectionId,
          });
        }
        return { count: data.length };
      },
    },
    course: {
      findMany: async () =>
        Array.from(courses.values()).map((c) => ({
          ...c,
          topics: Array.from(topics.values())
            .filter((t) => t.courseId === c.id)
            .sort((a, b) => a.weekNumber - b.weekNumber),
        })),
    },
    question: {
      count: async ({ where }: { where?: { status?: string } } = {}) =>
        questions.filter((q) => !where?.status || q.status === where.status).length,
      findMany: async ({
        where,
        take,
      }: {
        where?: { status?: string };
        take?: number;
      } = {}) =>
        questions
          .filter((q) => !where?.status || q.status === where.status)
          .slice(0, take ?? 50)
          .map((q) => {
            const t = topics.get(q.topicId)!;
            const c = courses.get(t.courseId)!;
            return {
              ...q,
              topic: {
                stationCode: t.stationCode,
                course: { code: c.code },
              },
            };
          }),
    },
    quizAttempt: {
      count: async () => quizAttempts.filter((a) => a.completedAt !== null).length,
      findMany: async ({
        where,
      }: {
        where?: {
          userId?: { in?: string[] };
          completedAt?: { gte?: Date; not?: null };
        };
      } = {}) =>
        quizAttempts.filter((a) => {
          if (where?.userId?.in && !where.userId.in.includes(a.userId)) return false;
          if (where?.completedAt?.not === null && a.completedAt === null) return false;
          if (
            where?.completedAt?.gte &&
            (!a.completedAt || a.completedAt < where.completedAt.gte)
          ) {
            return false;
          }
          return true;
        }),
    },
    quizAnswer: {
      findMany: async ({ where }: { where?: { userId?: { in?: string[] } } } = {}) =>
        quizAnswers
          .filter((a) => !where?.userId?.in || where.userId.in.includes(a.userId))
          .map((a) => ({
            ...a,
            question: {
              topicId: questions.find((q) => q.id === a.questionId)?.topicId ?? "",
            },
          })),
    },
    xpRule: {
      findMany: async () => Array.from(xpRules.values()),
      findUnique: async ({ where }: { where: { key: string } }) => xpRules.get(where.key) ?? null,
      update: async ({ where, data }: { where: { key: string }; data: Partial<XpRule> }) => {
        const existing = xpRules.get(where.key)!;
        const next = { ...existing, ...data, updatedAt: new Date() };
        xpRules.set(where.key, next);
        return next;
      },
    },
    xpEvent: {
      count: async ({ where }: { where?: { status?: string; userId?: string } } = {}) =>
        xpEvents.filter(
          (e) =>
            (!where?.status || e.status === where.status) &&
            (!where?.userId || e.userId === where.userId),
        ).length,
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
        if (where.userId_ruleKey_sourceType_sourceId) {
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
        }
        return null;
      },
      create: async ({ data }: { data: (typeof xpEvents)[number] }) => {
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
      findMany: async ({
        where,
        take,
      }: {
        where?: {
          userId?: string | { in?: string[] };
          ruleKey?: string;
          status?: string;
          createdAt?: { gte?: Date };
        };
        take?: number;
      } = {}) => {
        let rows = xpEvents.filter((e) => {
          if (typeof where?.userId === "string" && e.userId !== where.userId) return false;
          if (
            typeof where?.userId === "object" &&
            where.userId?.in &&
            !where.userId.in.includes(e.userId)
          ) {
            return false;
          }
          if (where?.ruleKey && e.ruleKey !== where.ruleKey) return false;
          if (where?.status && e.status !== where.status) return false;
          if (where?.createdAt?.gte && e.createdAt < where.createdAt.gte) return false;
          return true;
        });
        if (take) rows = rows.slice(0, take);
        return rows;
      },
      aggregate: async ({ where }: { where: { userId: string; status?: string } }) => {
        const sum = xpEvents
          .filter((e) => e.userId === where.userId && (!where.status || e.status === where.status))
          .reduce((s, e) => s + e.amount, 0);
        return { _sum: { amount: sum } };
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
    badge: {
      findMany: async () => badges,
    },
    userBadge: {
      findMany: async () => userBadges,
    },
    quest: {
      findMany: async () =>
        quests.map((q) => ({
          ...q,
          course: null,
          topic: null,
          badge: null,
        })),
      findUnique: async ({ where }: { where: { id: string } }) =>
        quests.find((q) => q.id === where.id) ?? null,
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof quests)[number]>;
      }) => {
        const row = quests.find((q) => q.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
    },
    questProgress: {
      findMany: async () => questProgress,
      upsert: async ({
        where,
        create,
      }: {
        where: { userId_questId: { userId: string; questId: string } };
        create: { userId: string; questId: string; currentCount?: number; completed?: boolean };
      }) => ({
        id: `qp-${questProgress.length + 1}`,
        userId: where.userId_questId.userId,
        questId: where.userId_questId.questId,
        currentCount: create.currentCount ?? 1,
        completed: create.completed ?? false,
      }),
    },
    league: {
      findMany: async () =>
        leagues.map((l) => ({
          ...l,
          _count: { memberships: l.memberCount },
        })),
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "lg-1",
        processedAt: null,
        createdAt: new Date(),
        ...data,
      }),
      count: async () => leagues.filter((l) => l.processedAt === null).length,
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
    battle: {
      findMany: async () => battles,
      count: async ({ where }: { where?: { status?: string } } = {}) =>
        battles.filter((b) => !where?.status || b.status === where.status).length,
    },
    integrityFlag: {
      count: async ({ where }: { where?: { status?: string } } = {}) =>
        integrityFlags.filter((f) => !where?.status || f.status === where.status).length,
      findMany: async ({
        where,
        take,
      }: {
        where?: { userId?: { in?: string[] } };
        take?: number;
      } = {}) =>
        integrityFlags
          .filter((f) => !where?.userId?.in || (f.userId && where.userId.in.includes(f.userId)))
          .slice(0, take ?? 50)
          .map((f) => ({
            ...f,
            user: f.userId ? (users.get(f.userId) ?? null) : null,
          })),
    },
    auditLog: {
      findMany: async ({
        where,
        take,
      }: {
        where?: { entityType?: string; action?: string; OR?: Record<string, unknown>[] };
        take?: number;
      } = {}) => {
        let rows = [...auditLogs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        if (where?.entityType) rows = rows.filter((r) => r.entityType === where.entityType);
        if (where?.action) rows = rows.filter((r) => r.action === where.action);
        if (where?.OR) {
          const searchStr = JSON.stringify(where.OR);
          const m = /"contains":"([^"]+)"/.exec(searchStr);
          if (m?.[1]) {
            const q = m[1].toLowerCase();
            rows = rows.filter(
              (r) =>
                r.action.toLowerCase().includes(q) ||
                r.entityId.toLowerCase().includes(q) ||
                (r.reason ?? "").toLowerCase().includes(q),
            );
          }
        }
        if (take) rows = rows.slice(0, take);
        return rows.map((r) => ({
          ...r,
          actor: r.actorId ? (users.get(r.actorId) ?? null) : null,
        }));
      },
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
      findMany: async ({
        where,
      }: {
        where: { userId?: { in?: string[] }; type?: string; localDateKey?: string };
      }) =>
        notifications.filter(
          (n) =>
            (!where.userId?.in || where.userId.in.includes(n.userId)) &&
            (!where.type || n.type === where.type) &&
            (!where.localDateKey || n.localDateKey === where.localDateKey),
        ),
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
    testResult: { findMany: async () => [] },
    codingSubmission: { findMany: async () => [] },
    codingProfile: { findMany: async () => [] },
  } as unknown as PrismaClient;

  return {
    prisma,
    campuses,
    sections,
    users,
    facultySections,
    courses,
    topics,
    questions,
    quizAttempts,
    quizAnswers,
    xpRules,
    xpEvents,
    badges,
    userBadges,
    quests,
    questProgress,
    leagues,
    battles,
    integrityFlags,
    auditLogs,
    notifications,
    setUseMaterializedViewSql(val: boolean) {
      enableMaterializedViewSql = val;
    },
  };
}
