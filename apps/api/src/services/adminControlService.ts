import type { PrismaClient, UserRole } from "@prisma/client";
import type { AdminSystemHealthView, Difficulty, XpRulePreviewResult } from "@studyyatra/shared";
import { award, type XpAwardEventInput, type XpRuleDefinition } from "@studyyatra/xp-engine";
import type { FastifyBaseLogger } from "fastify";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import type { ReadinessProbes } from "../lib/probes.js";
import type { DashboardAggregationService } from "./dashboardAggregationService.js";
import { toLocalDateKey } from "./streakService.js";
import type { XpRulesService } from "./xpRulesService.js";

const VALID_SPECIAL_FORMULAS = new Set(["FIXED", "QUEST_CONFIGURED", "BATTLE_CONFIGURED"]);

export function validateXpRuleFormula(
  ruleKey: string,
  formula: string | null,
  amount: number,
): string | null {
  if (!Number.isInteger(amount) || amount < 0 || amount > 500) {
    return "Base amount must be an integer between 0 and 500 km.";
  }

  if (formula === null || formula.trim() === "") {
    if (ruleKey === "BIWEEKLY_TEST") {
      return "BIWEEKLY_TEST requires a scorePercent / <divisor> formula.";
    }
    return null;
  }

  const trimmed = formula.trim();
  if (VALID_SPECIAL_FORMULAS.has(trimmed)) {
    return null;
  }

  if (/^(BASE|\d+)\s*\+\s*\d+\s*\*\s*correctCount$/i.test(trimmed)) {
    return null;
  }

  const divMatch = /^scorePercent\s*\/\s*(\d+(?:\.\d+)?)$/i.exec(trimmed);
  if (divMatch) {
    const divisor = Number.parseFloat(divMatch[1] ?? "0");
    if (!Number.isFinite(divisor) || divisor <= 0) {
      return "scorePercent divisor must be strictly greater than 0.";
    }
    return null;
  }

  const diffMatch = /^DIFFICULTY:(.+)$/i.exec(trimmed);
  if (diffMatch && diffMatch[1]) {
    const entries = diffMatch[1].split(",").map((p) => p.trim());
    const found = new Set<string>();
    for (const part of entries) {
      const [k, v] = part.split("=").map((s) => s.trim());
      if (!k || v === undefined || !["EASY", "MEDIUM", "HARD"].includes(k)) {
        return `Invalid DIFFICULTY entry '${part}'. Expected EASY=X,MEDIUM=Y,HARD=Z.`;
      }
      const parsed = Number(v);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 500) {
        return `Invalid DIFFICULTY amount '${v}' for ${k}.`;
      }
      found.add(k);
    }
    if (found.size < 3) {
      return "DIFFICULTY formula must define EASY, MEDIUM, and HARD values.";
    }
    return null;
  }

  const streakMatch = /^STREAK_CYCLE:(\d+)$/i.exec(trimmed);
  if (streakMatch) {
    const days = Number.parseInt(streakMatch[1] ?? "0", 10);
    if (days < 1 || days > 90) {
      return "STREAK_CYCLE days must be between 1 and 90.";
    }
    return null;
  }

  return `Unsupported XP rule formula '${trimmed}'. Allowed: FIXED, BASE + N * correctCount, scorePercent / D, DIFFICULTY:EASY=X,MEDIUM=Y,HARD=Z, or STREAK_CYCLE:N.`;
}

function buildRulePreviewScenarios(
  ruleKey: string,
  currentRule: XpRuleDefinition,
  draftRule: XpRuleDefinition,
): XpRulePreviewResult["scenarios"] {
  const sampleCases: { label: string; event: XpAwardEventInput; actionsToday?: number }[] = [];

  switch (ruleKey) {
    case "DAILY_QUIZ":
      for (const correct of [0, 3, 5]) {
        sampleCases.push({
          label: `Daily Quiz (${correct}/5 correct)`,
          event: {
            userId: "preview-stu",
            ruleKey,
            sourceType: "DAILY_QUIZ",
            sourceId: `q-${correct}`,
            verifiedSource: true,
            payload: { correctCount: correct, totalQuestions: 5 },
          },
        });
      }
      break;
    case "BIWEEKLY_TEST":
      for (const scorePercent of [44, 75, 92]) {
        sampleCases.push({
          label: `Bi-Weekly Test (${scorePercent}%)`,
          event: {
            userId: "preview-stu",
            ruleKey,
            sourceType: "TEST_RESULT",
            sourceId: `t-${scorePercent}`,
            verifiedSource: true,
            payload: { scorePercent },
          },
        });
      }
      break;
    case "CODING_PROBLEM":
      for (const difficulty of ["EASY", "MEDIUM", "HARD"] as const) {
        sampleCases.push({
          label: `Verified Coding (${difficulty})`,
          event: {
            userId: "preview-stu",
            ruleKey,
            sourceType: "CODING_SUBMISSION",
            sourceId: `c-${difficulty}`,
            verifiedSource: true,
            payload: { difficulty },
          },
        });
      }
      sampleCases.push({
        label: "11th Coding Problem in a Day",
        actionsToday: 10,
        event: {
          userId: "preview-stu",
          ruleKey,
          sourceType: "CODING_SUBMISSION",
          sourceId: "c-cap",
          verifiedSource: true,
          payload: { difficulty: "MEDIUM" },
        },
      });
      break;
    case "STREAK_BONUS":
      sampleCases.push({
        label: "Reaching Streak Milestone",
        event: {
          userId: "preview-stu",
          ruleKey,
          sourceType: "STREAK",
          sourceId: "cycle-1",
          verifiedSource: true,
          payload: { streakDays: 7, lastBonusStreakDays: 0 },
        },
      });
      break;
    case "HELP_PEER":
      sampleCases.push(
        {
          label: "1st Peer Help Today",
          actionsToday: 0,
          event: {
            userId: "preview-stu",
            ruleKey,
            sourceType: "PEER_HELP",
            sourceId: "hp-1",
            verifiedSource: true,
          },
        },
        {
          label: "4th Peer Help Today",
          actionsToday: 3,
          event: {
            userId: "preview-stu",
            ruleKey,
            sourceType: "PEER_HELP",
            sourceId: "hp-4",
            verifiedSource: true,
          },
        },
      );
      break;
    case "ATTEND_CLASS":
      sampleCases.push(
        {
          label: "Present in Official Class",
          event: {
            userId: "preview-stu",
            ruleKey,
            sourceType: "ATTENDANCE",
            sourceId: "att-1",
            verifiedSource: true,
            payload: { present: true },
          },
        },
        {
          label: "Absent (Design Rule: No Negative XP)",
          event: {
            userId: "preview-stu",
            ruleKey,
            sourceType: "ATTENDANCE",
            sourceId: "att-2",
            verifiedSource: true,
            payload: { present: false },
          },
        },
      );
      break;
    case "SUBMIT_ASSIGNMENT":
      sampleCases.push({
        label: "On-Time Assignment Submission",
        event: {
          userId: "preview-stu",
          ruleKey,
          sourceType: "SUBMISSION",
          sourceId: "sub-1",
          verifiedSource: true,
          payload: { onTime: true },
        },
      });
      break;
    default:
      sampleCases.push({
        label: `Standard ${ruleKey} Action`,
        event: {
          userId: "preview-stu",
          ruleKey,
          sourceType: "PREVIEW",
          sourceId: "p-1",
          verifiedSource: true,
          payload: { questRewardXp: currentRule.amount, battleBonusXp: currentRule.amount },
        },
      });
      break;
  }

  return sampleCases.map((sc) => {
    const ctx = {
      actionsCompletedToday: sc.actionsToday ?? 0,
      duplicateSourceExists: false,
    };
    const currRes = award(sc.event, currentRule, ctx);
    const nextRes = award(sc.event, draftRule, ctx);
    return {
      label: sc.label,
      currentXp: currRes.amount,
      projectedXp: nextRes.amount,
      reason: nextRes.awarded ? nextRes.reason : `Rejected: ${nextRes.reason}`,
    };
  });
}

export class AdminControlService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly rulesService: XpRulesService,
    private readonly probes: ReadinessProbes,
    private readonly dashboardAggregation: DashboardAggregationService,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  public async getXpRulesWithHistory() {
    const [rules, historyLogs] = await Promise.all([
      this.prisma.xpRule.findMany({ orderBy: { key: "asc" } }),
      this.prisma.auditLog.findMany({
        where: { entityType: "XpRule" },
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          actor: { select: { name: true, email: true } },
        },
      }),
    ]);

    return {
      rules: rules.map((r) => ({
        key: r.key,
        label: r.label,
        amount: r.amount,
        formula: r.formula,
        dailyCap: r.dailyCap,
        perSourceUnique: r.perSourceUnique,
        enabled: r.enabled,
        updatedAt: r.updatedAt.toISOString(),
      })),
      history: historyLogs.map((log) => ({
        id: log.id,
        ruleKey: log.entityId,
        actorName: log.actor ? `${log.actor.name} (${log.actor.email})` : "System",
        reason: log.reason,
        metadata: log.metadata,
        createdAt: log.createdAt.toISOString(),
      })),
    };
  }

  public async previewXpRuleChange(
    ruleKey: string,
    draft: {
      amount: number;
      formula: string | null;
      dailyCap: number | null;
      perSourceUnique: boolean;
      enabled: boolean;
    },
  ): Promise<XpRulePreviewResult> {
    const existing = await this.prisma.xpRule.findUnique({ where: { key: ruleKey } });
    if (!existing) {
      throw new NotFoundError(`XP rule '${ruleKey}' not found.`);
    }

    const validationError = validateXpRuleFormula(ruleKey, draft.formula, draft.amount);
    const currentDef: XpRuleDefinition = {
      key: existing.key,
      amount: existing.amount,
      formula: existing.formula,
      dailyCap: existing.dailyCap,
      perSourceUnique: existing.perSourceUnique,
      enabled: existing.enabled,
    };
    const draftDef: XpRuleDefinition = {
      key: existing.key,
      amount: draft.amount,
      formula: draft.formula,
      dailyCap: draft.dailyCap,
      perSourceUnique: draft.perSourceUnique,
      enabled: draft.enabled,
    };

    if (validationError) {
      return {
        ruleKey,
        valid: false,
        validationError,
        historicalWindowDays: 7,
        affectedEventsCount: 0,
        affectedStudentsCount: 0,
        currentTotalXp: 0,
        projectedTotalXp: 0,
        deltaXp: 0,
        deltaPct: 0,
        scenarios: [],
      };
    }

    const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000);
    const recentEvents = await this.prisma.xpEvent.findMany({
      where: {
        ruleKey,
        status: "ACTIVE",
        createdAt: { gte: sevenDaysAgo },
      },
      orderBy: { createdAt: "asc" },
      select: {
        userId: true,
        sourceType: true,
        sourceId: true,
        amount: true,
        metadata: true,
        createdAt: true,
      },
    });

    let currentTotalXp = 0;
    let projectedTotalXp = 0;
    const perUserDayCount = new Map<string, number>();
    const affectedUsers = new Set<string>();

    for (const ev of recentEvents) {
      affectedUsers.add(ev.userId);
      currentTotalXp += ev.amount;

      const dayKey = `${ev.userId}:${toLocalDateKey(ev.createdAt, "Asia/Kolkata")}`;
      const priorToday = perUserDayCount.get(dayKey) ?? 0;
      const meta = (ev.metadata ?? {}) as Record<string, unknown>;

      let scorePercent: number | undefined =
        typeof meta.scorePercent === "number" ? meta.scorePercent : undefined;
      // If metadata lacks scorePercent for historical BIWEEKLY_TEST seed, infer safely from current rule
      if (ruleKey === "BIWEEKLY_TEST" && scorePercent === undefined) {
        const currDivMatch = /^scorePercent\s*\/\s*(\d+(?:\.\d+)?)$/i.exec(
          currentDef.formula ?? "scorePercent / 2",
        );
        const currDiv = currDivMatch?.[1] ? Number.parseFloat(currDivMatch[1]) : 2;
        scorePercent = Math.min(100, Math.round(ev.amount * currDiv));
      }

      const payload: XpAwardEventInput["payload"] = {
        present: true,
        onTime: true,
        ...(typeof meta.correctCount === "number" ? { correctCount: meta.correctCount } : {}),
        ...(typeof meta.totalQuestions === "number" ? { totalQuestions: meta.totalQuestions } : {}),
        ...(scorePercent !== undefined ? { scorePercent } : {}),
        ...(meta.difficulty === "EASY" || meta.difficulty === "MEDIUM" || meta.difficulty === "HARD"
          ? { difficulty: meta.difficulty as Difficulty }
          : {}),
        ...(ruleKey === "STREAK_BONUS" ? { streakDays: 7, lastBonusStreakDays: 0 } : {}),
        ...(ruleKey === "QUEST_REWARD" ? { questRewardXp: draftDef.amount } : {}),
        ...(ruleKey === "BATTLE_BONUS" ? { battleBonusXp: draftDef.amount } : {}),
      };

      const projected = award(
        {
          userId: ev.userId,
          ruleKey,
          sourceType: ev.sourceType,
          sourceId: ev.sourceId,
          verifiedSource: true,
          payload,
        },
        draftDef,
        { actionsCompletedToday: priorToday, duplicateSourceExists: false },
      );

      if (projected.awarded) {
        projectedTotalXp += projected.amount;
        perUserDayCount.set(dayKey, priorToday + 1);
      }
    }

    const deltaXp = projectedTotalXp - currentTotalXp;
    const deltaPct = currentTotalXp > 0 ? Math.round((deltaXp / currentTotalXp) * 1000) / 10 : 0;

    return {
      ruleKey,
      valid: true,
      validationError: null,
      historicalWindowDays: 7,
      affectedEventsCount: recentEvents.length,
      affectedStudentsCount: affectedUsers.size,
      currentTotalXp,
      projectedTotalXp,
      deltaXp,
      deltaPct,
      scenarios: buildRulePreviewScenarios(ruleKey, currentDef, draftDef),
    };
  }

  public async updateXpRule(
    ruleKey: string,
    patch: {
      amount: number;
      formula: string | null;
      dailyCap: number | null;
      perSourceUnique: boolean;
      enabled: boolean;
      reason: string;
    },
    actorId: string,
  ) {
    const existing = await this.prisma.xpRule.findUnique({ where: { key: ruleKey } });
    if (!existing) {
      throw new NotFoundError(`XP rule '${ruleKey}' not found.`);
    }

    const validationError = validateXpRuleFormula(ruleKey, patch.formula, patch.amount);
    if (validationError) {
      throw new ValidationError(validationError);
    }

    const updated = await this.rulesService.updateRule(
      ruleKey,
      {
        amount: patch.amount,
        formula: patch.formula,
        dailyCap: patch.dailyCap,
        perSourceUnique: patch.perSourceUnique,
        enabled: patch.enabled,
        reason: patch.reason,
      },
      actorId,
    );

    await this.dashboardAggregation.invalidateCache();
    this.logger?.info({ ruleKey, actorId }, "Admin updated XP rule and invalidated caches");
    return updated;
  }

  public async listBadgesAndQuests() {
    const [badges, quests, unlockedRows, completedRows] = await Promise.all([
      this.prisma.badge.findMany({ orderBy: [{ category: "asc" }, { createdAt: "desc" }] }),
      this.prisma.quest.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          course: { select: { id: true, code: true, title: true } },
          topic: { select: { id: true, weekNumber: true, stationCode: true, title: true } },
          badge: { select: { id: true, code: true, name: true, iconKey: true } },
        },
      }),
      this.prisma.userBadge.findMany({ select: { badgeId: true } }),
      this.prisma.questProgress.findMany({
        where: { completed: true },
        select: { questId: true },
      }),
    ]);

    const badgeCounts = new Map<string, number>();
    for (const r of unlockedRows) {
      badgeCounts.set(r.badgeId, (badgeCounts.get(r.badgeId) ?? 0) + 1);
    }
    const questCounts = new Map<string, number>();
    for (const r of completedRows) {
      questCounts.set(r.questId, (questCounts.get(r.questId) ?? 0) + 1);
    }

    return {
      badges: badges.map((b) => ({
        ...b,
        awardedCount: badgeCounts.get(b.id) ?? 0,
      })),
      quests: quests.map((q) => ({
        ...q,
        completedCount: questCounts.get(q.id) ?? 0,
      })),
    };
  }

  public async updateQuest(
    questId: string,
    patch: {
      title?: string;
      description?: string;
      targetCount?: number;
      rewardXp?: number;
      active?: boolean;
      reason: string;
    },
    actorId: string,
  ) {
    const existing = await this.prisma.quest.findUnique({ where: { id: questId } });
    if (!existing) {
      throw new NotFoundError(`Quest '${questId}' not found.`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const q = await tx.quest.update({
        where: { id: questId },
        data: {
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.targetCount !== undefined ? { targetCount: patch.targetCount } : {}),
          ...(patch.rewardXp !== undefined ? { rewardXp: patch.rewardXp } : {}),
          ...(patch.active !== undefined ? { active: patch.active } : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          action: "ADMIN_QUEST_UPDATED",
          entityType: "Quest",
          entityId: q.id,
          reason: patch.reason,
          metadata: { active: q.active, targetCount: q.targetCount, rewardXp: q.rewardXp },
        },
      });
      return q;
    });

    return updated;
  }

  public async listLeaguesAndBattles() {
    const [leagues, battles] = await Promise.all([
      this.prisma.league.findMany({
        orderBy: [{ weekStart: "desc" }, { tier: "desc" }, { bracketNumber: "asc" }],
        take: 40,
        include: {
          _count: { select: { memberships: true } },
        },
      }),
      this.prisma.battle.findMany({
        orderBy: [{ startsAt: "desc" }],
        take: 25,
        include: {
          teams: { orderBy: { totalXp: "desc" } },
        },
      }),
    ]);

    return {
      leagues: leagues.map((l) => ({
        id: l.id,
        weekStart: l.weekStart.toISOString().slice(0, 10),
        weekEnd: l.weekEnd.toISOString().slice(0, 10),
        tier: l.tier,
        zoneName: l.zoneName,
        bracketNumber: l.bracketNumber,
        campusGroup: l.campusGroup,
        memberCount: l._count.memberships,
        processedAt: l.processedAt?.toISOString() ?? null,
      })),
      battles: battles.map((b) => ({
        id: b.id,
        title: b.title,
        battleType: b.battleType,
        status: b.status,
        problemType: b.problemType,
        ruleKey: b.ruleKey,
        startsAt: b.startsAt.toISOString(),
        endsAt: b.endsAt.toISOString(),
        finalizedAt: b.finalizedAt?.toISOString() ?? null,
        teams: b.teams.map((t) => ({
          id: t.id,
          teamKey: t.teamKey,
          teamName: t.teamName,
          totalXp: t.totalXp,
          participantCount: t.participantCount,
          submissionCount: t.submissionCount,
        })),
      })),
    };
  }

  public async listUsers(params: { search?: string; role?: UserRole; limit?: number }) {
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 150);
    const where: Record<string, unknown> = {};
    if (params.role) {
      where.role = params.role;
    }
    if (params.search && params.search.trim().length > 0) {
      const q = params.search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { displayAlias: { contains: q, mode: "insensitive" } },
      ];
    }

    const [users, campuses, sections] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ role: "desc" }, { createdAt: "desc" }],
        take: limit,
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          campusId: true,
          sectionId: true,
          displayAlias: true,
          isAnonymous: true,
          optOutLeaderboard: true,
          onboardingCompleted: true,
          emailVerifiedAt: true,
          failedLoginAttempts: true,
          lockedUntil: true,
          lastActiveAt: true,
          campus: { select: { code: true, name: true } },
          section: { select: { code: true, name: true } },
          facultySections: { select: { sectionId: true } },
        },
      }),
      this.prisma.campus.findMany({ orderBy: { code: "asc" } }),
      this.prisma.section.findMany({
        orderBy: [{ campus: { code: "asc" } }, { code: "asc" }],
        include: { campus: { select: { code: true } } },
      }),
    ]);

    return {
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        campusId: u.campusId,
        campusCode: u.campus?.code ?? null,
        sectionId: u.sectionId,
        sectionCode: u.section?.code ?? null,
        displayAlias: u.displayAlias,
        isAnonymous: u.isAnonymous,
        optOutLeaderboard: u.optOutLeaderboard,
        onboardingCompleted: u.onboardingCompleted,
        emailVerified: u.emailVerifiedAt !== null,
        isLocked: u.lockedUntil !== null && u.lockedUntil > new Date(),
        lastActiveAt: u.lastActiveAt?.toISOString() ?? null,
        assignedSectionIds: u.facultySections.map((fs) => fs.sectionId),
      })),
      campuses,
      sections: sections.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        campusId: s.campusId,
        campusCode: s.campus.code,
      })),
    };
  }

  public async updateUser(
    userId: string,
    patch: {
      role?: UserRole;
      campusId?: string | null;
      sectionId?: string | null;
      assignedSectionIds?: string[];
      optOutLeaderboard?: boolean;
      unlockAccount?: boolean;
      verifyEmail?: boolean;
      reason: string;
    },
    actorId: string,
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, email: true },
    });
    if (!existing) {
      throw new NotFoundError(`User '${userId}' not found.`);
    }

    if (patch.assignedSectionIds && patch.assignedSectionIds.length > 0) {
      const validSections = await this.prisma.section.findMany({
        where: { id: { in: patch.assignedSectionIds } },
        select: { id: true },
      });
      if (validSections.length !== new Set(patch.assignedSectionIds).size) {
        throw new ValidationError("One or more assignedSectionIds do not exist.");
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          ...(patch.role !== undefined ? { role: patch.role } : {}),
          ...(patch.campusId !== undefined ? { campusId: patch.campusId } : {}),
          ...(patch.sectionId !== undefined ? { sectionId: patch.sectionId } : {}),
          ...(patch.optOutLeaderboard !== undefined
            ? { optOutLeaderboard: patch.optOutLeaderboard }
            : {}),
          ...(patch.unlockAccount ? { failedLoginAttempts: 0, lockedUntil: null } : {}),
          ...(patch.verifyEmail ? { emailVerifiedAt: new Date() } : {}),
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          campusId: true,
          sectionId: true,
        },
      });

      if (patch.assignedSectionIds !== undefined) {
        await tx.facultySection.deleteMany({ where: { facultyId: userId } });
        const uniqueSecIds = Array.from(new Set(patch.assignedSectionIds));
        if (uniqueSecIds.length > 0) {
          await tx.facultySection.createMany({
            data: uniqueSecIds.map((sectionId) => ({
              facultyId: userId,
              sectionId,
            })),
            skipDuplicates: true,
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: "ADMIN_USER_UPDATED",
          entityType: "User",
          entityId: userId,
          reason: patch.reason,
          metadata: {
            previousRole: existing.role,
            newRole: user.role,
            assignedSectionIds: patch.assignedSectionIds ?? null,
            unlocked: patch.unlockAccount ?? false,
          },
        },
      });

      return user;
    });

    await this.dashboardAggregation.invalidateCache();
    return updated;
  }

  public async listAuditLogs(params: {
    action?: string;
    entityType?: string;
    search?: string;
    limit?: number;
  }) {
    const limit = Math.min(Math.max(params.limit ?? 60, 1), 200);
    const where: Record<string, unknown> = {};
    if (params.action && params.action.trim()) {
      where.action = params.action.trim();
    }
    if (params.entityType && params.entityType.trim()) {
      where.entityType = params.entityType.trim();
    }
    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      where.OR = [
        { entityId: { contains: q, mode: "insensitive" } },
        { reason: { contains: q, mode: "insensitive" } },
        { action: { contains: q, mode: "insensitive" } },
      ];
    }

    const logs = await this.prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        actor: { select: { id: true, name: true, email: true, role: true } },
      },
    });

    return {
      logs: logs.map((l) => ({
        id: l.id,
        action: l.action,
        entityType: l.entityType,
        entityId: l.entityId,
        reason: l.reason,
        metadata: l.metadata,
        createdAt: l.createdAt.toISOString(),
        actor: l.actor
          ? {
              id: l.actor.id,
              name: l.actor.name,
              email: l.actor.email,
              role: l.actor.role,
            }
          : null,
      })),
    };
  }

  public async getSystemHealth(): Promise<AdminSystemHealthView> {
    const [
      postgres,
      redis,
      lastMvRefresh,
      totalUsers,
      students,
      faculty,
      xpEventsActive,
      xpEventsVoided,
      quizAttemptsCompleted,
      openIntegrityFlags,
      liveBattles,
      currentWeekLeagues,
    ] = await Promise.all([
      this.probes.checkPostgres(),
      this.probes.checkRedis(),
      this.dashboardAggregation.getLastMaterializedViewRefreshAt(),
      this.prisma.user.count(),
      this.prisma.user.count({ where: { role: "STUDENT" } }),
      this.prisma.user.count({ where: { role: "FACULTY" } }),
      this.prisma.xpEvent.count({ where: { status: "ACTIVE" } }),
      this.prisma.xpEvent.count({ where: { status: "VOIDED" } }),
      this.prisma.quizAttempt.count({ where: { completedAt: { not: null } } }),
      this.prisma.integrityFlag.count({ where: { status: "OPEN" } }),
      this.prisma.battle.count({ where: { status: "LIVE" } }),
      this.prisma.league.count({ where: { processedAt: null } }),
    ]);

    return {
      checkedAt: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime() * 100) / 100,
      memoryRssMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
      postgres,
      redis,
      lastMaterializedViewRefreshAt: lastMvRefresh,
      counts: {
        totalUsers,
        students,
        faculty,
        xpEventsActive,
        xpEventsVoided,
        quizAttemptsCompleted,
        openIntegrityFlags,
        liveBattles,
        currentWeekLeagues,
      },
    };
  }
}
