import { Prisma, type PrismaClient } from "@prisma/client";
import type {
  AuthUser,
  Difficulty,
  FacultyDailyActivityPoint,
  FacultyDashboardView,
  QuestionSource,
  SilentStudentEntry,
  TopicHeatStatus,
  TopicStruggleStation,
} from "@studyyatra/shared";
import type { FastifyBaseLogger } from "fastify";
import { sha256Hex } from "../lib/crypto.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { assertFacultySectionAccess } from "../plugins/authGuard.js";
import type { NotificationService } from "./notificationService.js";
import { addDaysToDateKey, toLocalDateKey } from "./streakService.js";
import type { RedisCacheClient } from "./xpRulesService.js";

const DASHBOARD_CACHE_VERSION_KEY = "sy:dash:version";
const DASHBOARD_MV_REFRESH_KEY = "sy:dash:mv_refreshed_at";
const DASHBOARD_CACHE_TTL_SECONDS = 60;
const SILENT_THRESHOLD_DAYS = 5;

function classifyTopicHeat(accuracyPct: number | null): TopicHeatStatus {
  if (accuracyPct === null) return "NO_DATA";
  if (accuracyPct < 55) return "STRUGGLING";
  if (accuracyPct < 75) return "CAUTION";
  if (accuracyPct < 85) return "STEADY";
  return "SMOOTH";
}

function csvEscape(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface MvDailyActivityRow {
  section_id: string;
  activity_date: Date | string;
  active_student_count: number;
  quiz_completed_count: number;
  total_active_xp: number;
}

interface MvTopicAccuracyRow {
  topic_id: string;
  total_answers: number;
  correct_answers: number;
}

interface MvStudentSummaryRow {
  user_id: string;
  section_id: string | null;
  total_xp: number;
  weekly_xp: number;
  last_active_at: Date | null;
}

function normalizeSqlDateKey(val: Date | string): string {
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  return String(val).slice(0, 10);
}

export class DashboardAggregationService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly cache: RedisCacheClient,
    private readonly notificationService?: NotificationService,
    private readonly logger?: FastifyBaseLogger,
    private readonly defaultTimeZone = "Asia/Kolkata",
  ) {}

  public async invalidateCache(): Promise<void> {
    await this.cache.set(DASHBOARD_CACHE_VERSION_KEY, String(Date.now()), "EX", 86_400);
  }

  private async getCacheVersion(): Promise<string> {
    const ver = await this.cache.get(DASHBOARD_CACHE_VERSION_KEY);
    if (ver) return ver;
    const init = "1";
    await this.cache.set(DASHBOARD_CACHE_VERSION_KEY, init, "EX", 86_400);
    return init;
  }

  public async getLastMaterializedViewRefreshAt(): Promise<string | null> {
    const cached = await this.cache.get(DASHBOARD_MV_REFRESH_KEY);
    if (cached) return cached;
    try {
      const setting = await this.prisma.platformSetting.findUnique({
        where: { key: "mv_last_refreshed_at" },
        select: { value: true },
      });
      return setting?.value ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Refreshes PostgreSQL materialized views concurrently so 1,000+ student
   * Faculty & Admin dashboards read pre-aggregated summaries without locking writes.
   */
  public async refreshMaterializedViews(): Promise<{
    refreshedAt: string;
    usedConcurrentSql: boolean;
  }> {
    const refreshedAt = new Date().toISOString();
    let usedConcurrentSql = false;

    const prismaRaw = this.prisma as unknown as {
      $executeRawUnsafe?: (query: string) => Promise<unknown>;
    };

    if (typeof prismaRaw.$executeRawUnsafe === "function") {
      try {
        await prismaRaw.$executeRawUnsafe(
          'REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_section_daily_activity"',
        );
        await prismaRaw.$executeRawUnsafe(
          'REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_section_topic_accuracy"',
        );
        await prismaRaw.$executeRawUnsafe(
          'REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_student_xp_summary"',
        );
        usedConcurrentSql = true;
      } catch (error: unknown) {
        this.logger?.warn(
          { err: error },
          "CONCURRENTLY materialized view refresh fell back to non-concurrent/cache invalidation",
        );
      }
    }

    await this.cache.set(DASHBOARD_MV_REFRESH_KEY, refreshedAt, "EX", 86_400);
    try {
      await this.prisma.platformSetting.upsert({
        where: { key: "mv_last_refreshed_at" },
        update: { value: refreshedAt, description: "Last materialized view refresh timestamp" },
        create: {
          key: "mv_last_refreshed_at",
          value: refreshedAt,
          description: "Last materialized view refresh timestamp",
        },
      });
    } catch {
      // Ignore in mocked test harnesses that don't implement platformSetting
    }

    await this.invalidateCache();
    return { refreshedAt, usedConcurrentSql };
  }

  private async resolveScopedSections(
    actor: AuthUser,
    requestedSectionId?: string | null,
  ): Promise<{
    allowedSections: { id: string; code: string; name: string; campus: { code: string } }[];
    targetSectionIds: string[];
  }> {
    if (requestedSectionId) {
      assertFacultySectionAccess(actor, requestedSectionId);
    }

    const allSections = await this.prisma.section.findMany({
      orderBy: [{ campus: { code: "asc" } }, { code: "asc" }],
      include: { campus: { select: { code: true } } },
    });

    const allowedSections =
      actor.role === "ADMIN"
        ? allSections
        : allSections.filter((s) => actor.assignedSectionIds.includes(s.id));

    if (requestedSectionId) {
      const exists = allowedSections.find((s) => s.id === requestedSectionId);
      if (!exists) {
        throw new NotFoundError(`Section '${requestedSectionId}' not found in your scope.`);
      }
      return { allowedSections, targetSectionIds: [requestedSectionId] };
    }

    return {
      allowedSections,
      targetSectionIds: allowedSections.map((s) => s.id),
    };
  }

  private async tryReadMaterializedViews(params: {
    targetSectionIds: string[];
    start14DateKey: string;
    todayDateKey: string;
  }): Promise<{
    dailyRows: MvDailyActivityRow[];
    topicRows: MvTopicAccuracyRow[];
    studentRows: MvStudentSummaryRow[];
  } | null> {
    if (params.targetSectionIds.length === 0) {
      return { dailyRows: [], topicRows: [], studentRows: [] };
    }
    const prismaQuery = this.prisma as unknown as {
      $queryRaw?: <T = unknown>(query: Prisma.Sql) => Promise<T>;
    };
    if (typeof prismaQuery.$queryRaw !== "function") {
      return null;
    }

    try {
      const sectionJoin = Prisma.join(params.targetSectionIds);
      const [dailyRows, topicRows, studentRows] = await Promise.all([
        prismaQuery.$queryRaw<MvDailyActivityRow[]>(Prisma.sql`
          SELECT section_id, activity_date, active_student_count, quiz_completed_count, total_active_xp
          FROM "mv_section_daily_activity"
          WHERE section_id IN (${sectionJoin})
            AND activity_date >= ${params.start14DateKey}::date
            AND activity_date <= ${params.todayDateKey}::date
        `),
        prismaQuery.$queryRaw<MvTopicAccuracyRow[]>(Prisma.sql`
          SELECT
            topic_id,
            SUM(total_answers)::int AS total_answers,
            SUM(correct_answers)::int AS correct_answers
          FROM "mv_section_topic_accuracy"
          WHERE section_id IN (${sectionJoin})
          GROUP BY topic_id
        `),
        prismaQuery.$queryRaw<MvStudentSummaryRow[]>(Prisma.sql`
          SELECT user_id, section_id, total_xp, weekly_xp, last_active_at
          FROM "mv_student_xp_summary"
          WHERE section_id IN (${sectionJoin})
        `),
      ]);
      return { dailyRows, topicRows, studentRows };
    } catch (error: unknown) {
      this.logger?.debug(
        { err: error },
        "Materialized views unavailable in current DB context; computing direct Prisma aggregation.",
      );
      return null;
    }
  }

  public async getFacultyDashboard(params: {
    actor: AuthUser;
    sectionId?: string | null;
    now?: Date;
    bypassCache?: boolean;
  }): Promise<FacultyDashboardView> {
    const now = params.now ?? new Date();
    const todayDateKey = toLocalDateKey(now, this.defaultTimeZone);
    const start14DateKey = addDaysToDateKey(todayDateKey, -13);
    const start7DateKey = addDaysToDateKey(todayDateKey, -6);

    const { allowedSections, targetSectionIds } = await this.resolveScopedSections(
      params.actor,
      params.sectionId ?? null,
    );

    const cacheVer = await this.getCacheVersion();
    const scopeKey =
      params.sectionId ?? (params.actor.role === "ADMIN" ? "ADMIN_ALL" : `FAC_${params.actor.id}`);
    const cacheKey = `sy:dash:faculty:${cacheVer}:${scopeKey}:${todayDateKey}`;

    if (!params.bypassCache) {
      const cachedRaw = await this.cache.get(cacheKey);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as FacultyDashboardView;
        return { ...parsed, cacheHit: true };
      }
    }

    // Roster of students in target sections
    const students =
      targetSectionIds.length === 0
        ? []
        : await this.prisma.user.findMany({
            where: {
              role: "STUDENT",
              sectionId: { in: targetSectionIds },
            },
            orderBy: { name: "asc" },
            select: {
              id: true,
              name: true,
              displayAlias: true,
              isAnonymous: true,
              sectionId: true,
              lastActiveAt: true,
              section: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  campus: { select: { code: true } },
                },
              },
            },
          });

    const studentById = new Map(students.map((s) => [s.id, s]));
    const studentCountBySection = new Map<string, number>();
    for (const st of students) {
      if (st.sectionId) {
        studentCountBySection.set(st.sectionId, (studentCountBySection.get(st.sectionId) ?? 0) + 1);
      }
    }
    // Count students for all allowed sections (even if filtered to 1 section) for selector labels
    if (params.sectionId && allowedSections.length > 1) {
      const allSecCounts = await this.prisma.user.findMany({
        where: { role: "STUDENT", sectionId: { in: allowedSections.map((s) => s.id) } },
        select: { sectionId: true },
      });
      studentCountBySection.clear();
      for (const row of allSecCounts) {
        if (row.sectionId) {
          studentCountBySection.set(
            row.sectionId,
            (studentCountBySection.get(row.sectionId) ?? 0) + 1,
          );
        }
      }
    }

    const mvResult = await this.tryReadMaterializedViews({
      targetSectionIds,
      start14DateKey,
      todayDateKey,
    });
    const aggregationSource: "MATERIALIZED_VIEW" | "DIRECT_QUERY" = mvResult
      ? "MATERIALIZED_VIEW"
      : "DIRECT_QUERY";

    const dailySeriesMap = new Map<string, FacultyDailyActivityPoint>();
    for (let i = 0; i < 14; i += 1) {
      const dk = addDaysToDateKey(start14DateKey, i);
      dailySeriesMap.set(dk, {
        dateKey: dk,
        activeStudents: 0,
        quizCompletions: 0,
        totalXp: 0,
      });
    }

    const topicStatMap = new Map<string, { totalAnswers: number; correctAnswers: number }>();
    const studentIds = students.map((s) => s.id);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
    const fourteenDaysAgo = new Date(now.getTime() - 15 * 86_400_000);

    let dailyActiveStudents = 0;
    let weeklyActiveStudents = 0;
    let quizCompletionsToday = 0;
    let quizCompletions7d = 0;
    let quizCompletionRatePct = 0;

    if (mvResult) {
      for (const row of mvResult.dailyRows) {
        const dk = normalizeSqlDateKey(row.activity_date);
        const point = dailySeriesMap.get(dk);
        if (point) {
          point.activeStudents += row.active_student_count;
          point.quizCompletions += row.quiz_completed_count;
          point.totalXp += row.total_active_xp;
        }
      }
      dailyActiveStudents = dailySeriesMap.get(todayDateKey)?.activeStudents ?? 0;
      weeklyActiveStudents = mvResult.studentRows.filter(
        (s) =>
          s.weekly_xp > 0 ||
          (s.last_active_at !== null && new Date(s.last_active_at) >= sevenDaysAgo),
      ).length;

      for (const t of mvResult.topicRows) {
        topicStatMap.set(t.topic_id, {
          totalAnswers: t.total_answers,
          correctAnswers: t.correct_answers,
        });
      }

      // Compute distinct 7-day quiz completers cleanly
      const completedAttempts7d =
        studentIds.length === 0
          ? []
          : await this.prisma.quizAttempt.findMany({
              where: {
                userId: { in: studentIds },
                completedAt: { gte: sevenDaysAgo, not: null },
              },
              select: { userId: true, completedAt: true },
            });
      const distinctQuizUsers = new Set<string>();
      for (const a of completedAttempts7d) {
        distinctQuizUsers.add(a.userId);
        if (a.completedAt && toLocalDateKey(a.completedAt, this.defaultTimeZone) === todayDateKey) {
          quizCompletionsToday += 1;
        }
      }
      quizCompletions7d = completedAttempts7d.length;
      quizCompletionRatePct =
        students.length > 0
          ? Math.round((distinctQuizUsers.size / students.length) * 1000) / 10
          : 0;
    } else {
      // Direct Prisma aggregation parity path (matches materialized views 1:1)
      const [events14d, attempts14d, answers] =
        studentIds.length === 0
          ? [[], [], []]
          : await Promise.all([
              this.prisma.xpEvent.findMany({
                where: {
                  userId: { in: studentIds },
                  status: "ACTIVE",
                  createdAt: { gte: fourteenDaysAgo },
                },
                select: { userId: true, amount: true, createdAt: true },
              }),
              this.prisma.quizAttempt.findMany({
                where: {
                  userId: { in: studentIds },
                  completedAt: { gte: fourteenDaysAgo, not: null },
                },
                select: { userId: true, completedAt: true },
              }),
              this.prisma.quizAnswer.findMany({
                where: { userId: { in: studentIds } },
                select: {
                  isCorrect: true,
                  question: { select: { topicId: true } },
                },
              }),
            ]);

      const activeByDay = new Map<string, Set<string>>();
      const weeklyActiveUserSet = new Set<string>();
      for (const ev of events14d) {
        const dk = toLocalDateKey(ev.createdAt, this.defaultTimeZone);
        const point = dailySeriesMap.get(dk);
        if (point) {
          point.totalXp += ev.amount;
          const set = activeByDay.get(dk) ?? new Set<string>();
          set.add(ev.userId);
          activeByDay.set(dk, set);
        }
        if (ev.createdAt >= sevenDaysAgo) {
          weeklyActiveUserSet.add(ev.userId);
        }
      }

      const distinctQuizUsers7d = new Set<string>();
      for (const att of attempts14d) {
        if (!att.completedAt) continue;
        const dk = toLocalDateKey(att.completedAt, this.defaultTimeZone);
        const point = dailySeriesMap.get(dk);
        if (point) {
          point.quizCompletions += 1;
        }
        if (dk >= start7DateKey) {
          distinctQuizUsers7d.add(att.userId);
          quizCompletions7d += 1;
        }
        if (dk === todayDateKey) {
          quizCompletionsToday += 1;
        }
      }

      for (const [dk, set] of activeByDay.entries()) {
        const point = dailySeriesMap.get(dk);
        if (point) point.activeStudents = set.size;
      }

      for (const st of students) {
        if (st.lastActiveAt && st.lastActiveAt >= sevenDaysAgo) {
          weeklyActiveUserSet.add(st.id);
        }
      }

      dailyActiveStudents = dailySeriesMap.get(todayDateKey)?.activeStudents ?? 0;
      weeklyActiveStudents = weeklyActiveUserSet.size;
      quizCompletionRatePct =
        students.length > 0
          ? Math.round((distinctQuizUsers7d.size / students.length) * 1000) / 10
          : 0;

      for (const ans of answers) {
        const topicId = ans.question.topicId;
        const curr = topicStatMap.get(topicId) ?? { totalAnswers: 0, correctAnswers: 0 };
        curr.totalAnswers += 1;
        if (ans.isCorrect) curr.correctAnswers += 1;
        topicStatMap.set(topicId, curr);
      }
    }

    // Topic Heatmap along Routes
    const courses = await this.prisma.course.findMany({
      orderBy: { code: "asc" },
      include: {
        topics: {
          orderBy: { weekNumber: "asc" },
          select: { id: true, weekNumber: true, stationCode: true, title: true },
        },
      },
    });

    const topicHeatmap: TopicStruggleStation[] = [];
    for (const c of courses) {
      for (const t of c.topics) {
        const stats = topicStatMap.get(t.id) ?? { totalAnswers: 0, correctAnswers: 0 };
        const accuracyPct =
          stats.totalAnswers > 0
            ? Math.round((stats.correctAnswers / stats.totalAnswers) * 1000) / 10
            : null;
        topicHeatmap.push({
          courseId: c.id,
          courseCode: c.code,
          routeName: c.routeName,
          routeColor: c.routeColor,
          topicId: t.id,
          weekNumber: t.weekNumber,
          stationCode: t.stationCode,
          title: t.title,
          totalAnswers: stats.totalAnswers,
          correctAnswers: stats.correctAnswers,
          accuracyPct,
          status: classifyTopicHeat(accuracyPct),
        });
      }
    }

    // Silent students (5+ days)
    const silentCutoffMs = now.getTime() - SILENT_THRESHOLD_DAYS * 86_400_000;
    const rawSilent = students.filter(
      (s) => s.lastActiveAt === null || s.lastActiveAt.getTime() <= silentCutoffMs,
    );

    const silentIds = rawSilent.map((s) => s.id);
    const nudgedTodaySet = new Set<string>();
    if (silentIds.length > 0) {
      const todayNudges = await this.prisma.notification.findMany({
        where: {
          userId: { in: silentIds },
          type: "FACULTY_GENTLE_NUDGE",
          localDateKey: todayDateKey,
        },
        select: { userId: true },
      });
      for (const n of todayNudges) {
        nudgedTodaySet.add(n.userId);
      }
    }

    const silentStudents: SilentStudentEntry[] = rawSilent
      .map((s) => {
        const daysSilent = s.lastActiveAt
          ? Math.max(
              SILENT_THRESHOLD_DAYS,
              Math.floor((now.getTime() - s.lastActiveAt.getTime()) / 86_400_000),
            )
          : 30;
        return {
          id: s.id,
          name: s.name,
          displayAlias: s.displayAlias,
          isAnonymous: s.isAnonymous,
          sectionCode: s.section?.code ?? "UNASSIGNED",
          campusCode: s.section?.campus.code ?? "MSOT",
          lastActiveAt: s.lastActiveAt ? s.lastActiveAt.toISOString() : null,
          daysSilent,
          nudgedToday: nudgedTodaySet.has(s.id),
        };
      })
      .sort((a, b) => b.daysSilent - a.daysSilent || a.name.localeCompare(b.name));

    // Pending DRAFT questions, section-scoped anti-gaming flags, and recent voidable XP events
    const [pendingQuestionsCount, pendingQuestionsRaw, flaggedRaw, recentXpRaw] = await Promise.all(
      [
        this.prisma.question.count({ where: { status: "DRAFT" } }),
        this.prisma.question.findMany({
          where: { status: "DRAFT" },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: {
            id: true,
            prompt: true,
            difficulty: true,
            source: true,
            createdAt: true,
            topic: {
              select: {
                stationCode: true,
                course: { select: { code: true } },
              },
            },
          },
        }),
        studentIds.length === 0
          ? []
          : this.prisma.integrityFlag.findMany({
              where: { userId: { in: studentIds } },
              orderBy: { createdAt: "desc" },
              take: 25,
              select: {
                id: true,
                flagType: true,
                severity: true,
                status: true,
                summary: true,
                similarityScore: true,
                zScore: true,
                createdAt: true,
                userId: true,
              },
            }),
        studentIds.length === 0
          ? []
          : this.prisma.xpEvent.findMany({
              where: {
                userId: { in: studentIds },
                status: "ACTIVE",
              },
              orderBy: { createdAt: "desc" },
              take: 20,
              select: {
                id: true,
                userId: true,
                ruleKey: true,
                sourceType: true,
                amount: true,
                createdAt: true,
              },
            }),
      ],
    );

    const openFlagsCount = flaggedRaw.filter((f) => f.status === "OPEN").length;

    const totalStudents = students.length;
    const view: FacultyDashboardView = {
      generatedAt: now.toISOString(),
      cacheHit: false,
      aggregationSource,
      selectedSectionId: params.sectionId ?? null,
      sections: allowedSections.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        campusCode: s.campus.code,
        studentCount: studentCountBySection.get(s.id) ?? 0,
      })),
      metrics: {
        totalStudents,
        dailyActiveStudents,
        dailyActivePct:
          totalStudents > 0 ? Math.round((dailyActiveStudents / totalStudents) * 1000) / 10 : 0,
        weeklyActiveStudents,
        weeklyActivePct:
          totalStudents > 0 ? Math.round((weeklyActiveStudents / totalStudents) * 1000) / 10 : 0,
        quizCompletionsToday,
        quizCompletions7d,
        quizCompletionRatePct,
        silentStudentsCount: silentStudents.length,
        pendingQuestionsCount,
        openFlagsCount,
      },
      dailyActivitySeries: Array.from(dailySeriesMap.values()),
      topicHeatmap,
      silentStudents,
      pendingQuestions: pendingQuestionsRaw.map((q) => ({
        id: q.id,
        prompt: q.prompt,
        difficulty: q.difficulty as Difficulty,
        source: q.source as QuestionSource,
        stationCode: q.topic.stationCode,
        courseCode: q.topic.course.code,
        createdAt: q.createdAt.toISOString(),
      })),
      flaggedItems: flaggedRaw.map((f) => {
        const stu = f.userId ? studentById.get(f.userId) : undefined;
        return {
          id: f.id,
          flagType: f.flagType,
          severity: f.severity,
          status: f.status,
          summary: f.summary,
          similarityScore: f.similarityScore,
          zScore: f.zScore,
          createdAt: f.createdAt.toISOString(),
          studentName: stu ? stu.name : null,
          sectionCode: stu?.section?.code ?? null,
        };
      }),
      recentXpEvents: recentXpRaw.map((ev) => {
        const stu = studentById.get(ev.userId);
        return {
          id: ev.id,
          userId: ev.userId,
          studentName: stu?.name ?? "Unknown Student",
          studentAlias: stu?.displayAlias ?? "Express Rider",
          isAnonymous: stu?.isAnonymous ?? false,
          sectionCode: stu?.section?.code ?? "UNASSIGNED",
          ruleKey: ev.ruleKey,
          sourceType: ev.sourceType,
          amount: ev.amount,
          createdAt: ev.createdAt.toISOString(),
        };
      }),
    };

    await this.cache.set(cacheKey, JSON.stringify(view), "EX", DASHBOARD_CACHE_TTL_SECONDS);
    return view;
  }

  public async sendGentleNudge(params: {
    actor: AuthUser;
    studentId: string;
    customMessage?: string;
    now?: Date;
  }): Promise<{ nudged: boolean; alreadyNudgedToday: boolean; localDateKey: string }> {
    const now = params.now ?? new Date();
    const student = await this.prisma.user.findUnique({
      where: { id: params.studentId },
      select: {
        id: true,
        role: true,
        name: true,
        sectionId: true,
        timezone: true,
      },
    });

    if (!student || student.role !== "STUDENT") {
      throw new NotFoundError(`Student '${params.studentId}' not found.`);
    }
    if (!student.sectionId) {
      throw new ValidationError("Student has not been assigned to a section yet.");
    }

    assertFacultySectionAccess(params.actor, student.sectionId);

    const localDateKey = toLocalDateKey(now, student.timezone || this.defaultTimeZone);
    const existingToday = await this.prisma.notification.findFirst({
      where: {
        userId: student.id,
        type: "FACULTY_GENTLE_NUDGE",
        localDateKey,
      },
      select: { id: true },
    });
    if (existingToday) {
      return { nudged: false, alreadyNudgedToday: true, localDateKey };
    }

    const title = "Chai Break Check-In from Your Instructor";
    const body =
      params.customMessage?.trim() ||
      "We missed you at the station this week! Whenever you have 5 minutes, hop onto your Daily Quiz or Revise Later card — zero pressure, every stop moves your train forward.";

    if (this.notificationService) {
      await this.notificationService.dispatchNotification({
        userId: student.id,
        type: "FACULTY_GENTLE_NUDGE",
        localDateKey,
        title,
        body,
      });
    } else {
      await this.prisma.notification.create({
        data: {
          userId: student.id,
          type: "FACULTY_GENTLE_NUDGE",
          channel: "IN_APP",
          localDateKey,
          title,
          body,
        },
      });
    }

    await this.prisma.auditLog.create({
      data: {
        actorId: params.actor.id,
        action: "FACULTY_GENTLE_NUDGE",
        entityType: "User",
        entityId: student.id,
        reason: "Sent private non-shaming check-in reminder to 5+ day silent student",
        metadata: { sectionId: student.sectionId, localDateKey },
      },
    });

    await this.invalidateCache();
    return { nudged: true, alreadyNudgedToday: false, localDateKey };
  }

  /**
   * Privacy-safe faculty CSV export: strictly scoped to faculty's assigned section(s),
   * replacing anonymous students' real names and emails with displayAlias & redacted keys.
   */
  public async exportFacultyCsv(params: {
    actor: AuthUser;
    sectionId?: string | null;
    now?: Date;
  }): Promise<{ filename: string; contentType: string; body: string }> {
    const now = params.now ?? new Date();
    const { targetSectionIds } = await this.resolveScopedSections(
      params.actor,
      params.sectionId ?? null,
    );

    const students =
      targetSectionIds.length === 0
        ? []
        : await this.prisma.user.findMany({
            where: {
              role: "STUDENT",
              sectionId: { in: targetSectionIds },
            },
            orderBy: { displayAlias: "asc" },
            select: {
              id: true,
              name: true,
              email: true,
              displayAlias: true,
              isAnonymous: true,
              optOutLeaderboard: true,
              lastActiveAt: true,
              section: {
                select: {
                  code: true,
                  campus: { select: { code: true } },
                },
              },
            },
          });

    const studentIds = students.map((s) => s.id);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
    const [xpRows, attemptRows] =
      studentIds.length === 0
        ? [[], []]
        : await Promise.all([
            this.prisma.xpEvent.findMany({
              where: { userId: { in: studentIds }, status: "ACTIVE" },
              select: { userId: true, amount: true, createdAt: true },
            }),
            this.prisma.quizAttempt.findMany({
              where: { userId: { in: studentIds }, completedAt: { not: null } },
              select: { userId: true, correctCount: true, questionCount: true },
            }),
          ]);

    const totalXpMap = new Map<string, number>();
    const weeklyXpMap = new Map<string, number>();
    for (const ev of xpRows) {
      totalXpMap.set(ev.userId, (totalXpMap.get(ev.userId) ?? 0) + ev.amount);
      if (ev.createdAt >= sevenDaysAgo) {
        weeklyXpMap.set(ev.userId, (weeklyXpMap.get(ev.userId) ?? 0) + ev.amount);
      }
    }

    const quizCountMap = new Map<string, number>();
    for (const qa of attemptRows) {
      quizCountMap.set(qa.userId, (quizCountMap.get(qa.userId) ?? 0) + 1);
    }

    const header = [
      "SubjectKey",
      "DisplayName",
      "Email",
      "AnonymousMode",
      "LeaderboardOptOut",
      "CampusCode",
      "SectionCode",
      "TotalKm",
      "WeeklyKm",
      "QuizzesCompleted",
      "DaysSinceLastActive",
      "Silent5PlusDays",
    ].join(",");

    const rows = students.map((s) => {
      const subjectKey = s.isAnonymous ? `anon-${sha256Hex(s.id).slice(0, 12)}` : s.id;
      const displayName = s.isAnonymous ? s.displayAlias : s.name;
      const email = s.isAnonymous ? `${subjectKey}@redacted.local` : s.email;
      const daysSilent = s.lastActiveAt
        ? Math.max(0, Math.floor((now.getTime() - s.lastActiveAt.getTime()) / 86_400_000))
        : 30;
      return [
        csvEscape(subjectKey),
        csvEscape(displayName),
        csvEscape(email),
        csvEscape(s.isAnonymous),
        csvEscape(s.optOutLeaderboard),
        csvEscape(s.section?.campus.code ?? "MSOT"),
        csvEscape(s.section?.code ?? "UNASSIGNED"),
        csvEscape(totalXpMap.get(s.id) ?? 0),
        csvEscape(weeklyXpMap.get(s.id) ?? 0),
        csvEscape(quizCountMap.get(s.id) ?? 0),
        csvEscape(daysSilent),
        csvEscape(daysSilent >= SILENT_THRESHOLD_DAYS),
      ].join(",");
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: params.actor.id,
        action: "FACULTY_DASHBOARD_CSV_EXPORT",
        entityType: "Section",
        entityId: params.sectionId ?? "OWN_SECTIONS",
        reason: "Exported privacy-safe faculty section engagement report",
        metadata: { sectionIds: targetSectionIds, exportedRows: rows.length },
      },
    });

    return {
      filename: `studyyatra-faculty-report-${now.toISOString().slice(0, 10)}.csv`,
      contentType: "text/csv; charset=utf-8",
      body: [header, ...rows].join("\n"),
    };
  }
}
