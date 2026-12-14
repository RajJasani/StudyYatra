import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  BattleMvpView,
  BattleProblemItem,
  BattleProblemType,
  BattleScoreboardView,
  BattleTeamScoreView,
  BattleTypeValue,
  CreateBattleRequest,
  SanitizedBattleProblem,
  SubmitBattleActionRequest,
} from "@studyyatra/shared";
import { award, type XpRuleDefinition } from "@studyyatra/xp-engine";
import type { FastifyBaseLogger } from "fastify";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../lib/errors.js";
import type { BattleBatchIngestionWorker } from "./battleIngestionQueue.js";
import { sanitizeUserIdentity } from "./leaderboardService.js";
import type { NotificationService } from "./notificationService.js";
import type { XpLedgerService } from "./xpLedgerService.js";
import type { XpRulesService } from "./xpRulesService.js";

const NORMALIZATION_EXPLANATION =
  "Fair Normalization: Teams are ranked by Per-Participant Average XP (Total Team XP / Active Participants) so smaller sections compete fairly against large sections. Both Total XP and Per-Participant Average are shown.";

function computePerParticipantAvg(totalXp: number, participantCount: number): number {
  if (participantCount <= 0) return 0;
  return Number((totalXp / participantCount).toFixed(2));
}

function parseProblems(raw: unknown): BattleProblemItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is BattleProblemItem => Boolean(item && typeof item === "object"));
}

function sanitizeProblems(problems: readonly BattleProblemItem[]): SanitizedBattleProblem[] {
  return problems.map((p) => ({
    id: p.id,
    title: p.title,
    difficulty: p.difficulty,
    ...(p.prompt !== undefined ? { prompt: p.prompt } : {}),
    ...(p.options !== undefined ? { options: p.options } : {}),
  }));
}

export interface SubmitBattleResult {
  accepted: boolean;
  duplicate: boolean;
  status: "QUEUED" | "DUPLICATE_IGNORED";
  expectedXp: number;
  teamKey: string;
}

export class BattleService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly rulesService: XpRulesService,
    private readonly xpLedger: XpLedgerService,
    private readonly batchWorker: BattleBatchIngestionWorker,
    private readonly notificationService?: NotificationService,
    private readonly onBattleScoreChanged?: (battleId: string) => void,
    private readonly onBattleClosed?: (battleId: string, scoreboard: BattleScoreboardView) => void,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  public async createBattle(actorId: string, input: CreateBattleRequest, now = new Date()) {
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || startsAt >= endsAt) {
      throw new ValidationError("Battle endsAt must be strictly after startsAt.");
    }

    const rule = await this.rulesService.getRule(input.ruleKey);
    if (!rule) {
      throw new NotFoundError(`XP rule '${input.ruleKey}' not found.`);
    }

    const uniqueTargetIds = Array.from(new Set(input.teamTargetIds));
    if (uniqueTargetIds.length < 2) {
      throw new ValidationError("At least 2 distinct teams (sections or campuses) are required.");
    }

    const teamDefs: {
      teamKey: string;
      teamName: string;
      sectionId: string | null;
      campusId: string | null;
      eligibleCount: number;
    }[] = [];

    if (input.battleType === "SECTION_VS_SECTION") {
      const sections = await this.prisma.section.findMany({
        where: { id: { in: uniqueTargetIds } },
        include: { campus: { select: { code: true } } },
      });
      if (sections.length !== uniqueTargetIds.length) {
        throw new NotFoundError("One or more competing sections were not found.");
      }

      for (const sec of sections) {
        const eligibleCount = await this.prisma.user.count({
          where: { role: "STUDENT", sectionId: sec.id },
        });
        teamDefs.push({
          teamKey: `${sec.campus.code}-${sec.code}`,
          teamName: `${sec.campus.code} • ${sec.name}`,
          sectionId: sec.id,
          campusId: sec.campusId,
          eligibleCount,
        });
      }
    } else {
      const campuses = await this.prisma.campus.findMany({
        where: { id: { in: uniqueTargetIds } },
      });
      if (campuses.length !== uniqueTargetIds.length) {
        throw new NotFoundError("One or more competing campuses were not found.");
      }

      for (const camp of campuses) {
        const eligibleCount = await this.prisma.user.count({
          where: { role: "STUDENT", campusId: camp.id },
        });
        teamDefs.push({
          teamKey: camp.code,
          teamName: camp.name,
          sectionId: null,
          campusId: camp.id,
          eligibleCount,
        });
      }
    }

    const initialStatus = now >= endsAt ? "COMPLETED" : now >= startsAt ? "LIVE" : "SCHEDULED";

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.battle.create({
        data: {
          title: input.title,
          battleType: input.battleType,
          status: initialStatus,
          problemType: input.problemType,
          ruleKey: input.ruleKey,
          problemSetJson: input.problems as unknown as Prisma.InputJsonValue,
          createdById: actorId,
          startsAt,
          endsAt,
        },
      });

      await tx.battleTeam.createMany({
        data: teamDefs.map((t) => ({
          battleId: created.id,
          teamKey: t.teamKey,
          teamName: t.teamName,
          sectionId: t.sectionId,
          campusId: t.campusId,
          eligibleCount: t.eligibleCount,
        })),
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: "BATTLE_CREATED",
          entityType: "Battle",
          entityId: created.id,
          metadata: {
            battleType: created.battleType,
            problemType: created.problemType,
            ruleKey: created.ruleKey,
            teams: teamDefs.map((t) => t.teamKey),
          },
        },
      });

      return tx.battle.findUnique({
        where: { id: created.id },
        include: { teams: true },
      });
    });
  }

  public async listBattles(
    viewerUserId: string | null,
    now = new Date(),
  ): Promise<BattleScoreboardView[]> {
    await this.syncScheduledAndExpiredBattles(now);
    const battles = await this.prisma.battle.findMany({
      orderBy: [{ status: "asc" }, { startsAt: "desc" }],
      take: 30,
      select: { id: true },
    });

    const out: BattleScoreboardView[] = [];
    for (const b of battles) {
      const board = await this.getBattleScoreboard(b.id, viewerUserId, now);
      if (board) out.push(board);
    }
    return out;
  }

  public async syncScheduledAndExpiredBattles(now = new Date()): Promise<{
    activated: number;
    closed: number;
  }> {
    const activatedRes = await this.prisma.battle.updateMany({
      where: {
        status: "SCHEDULED",
        startsAt: { lte: now },
        endsAt: { gt: now },
      },
      data: { status: "LIVE" },
    });

    const expired = await this.prisma.battle.findMany({
      where: {
        finalizedAt: null,
        endsAt: { lte: now },
      },
      select: { id: true },
    });

    let closed = 0;
    for (const row of expired) {
      const didFinalize = await this.finalizeBattle(row.id, now);
      if (didFinalize) closed += 1;
    }

    return { activated: activatedRes.count, closed };
  }

  /**
   * High-throughput ingestion path engineered for 300+ simultaneous submitters:
   * - Validates active window, team membership, problem set, and computes points via XP engine.
   * - Atomically enforces submission idempotency in Redis (`SET NX`).
   * - Enqueues into Redis stream + increments live Redis team counters immediately (`202 Accepted`),
   *   letting Postgres batch worker absorb slow DB latency without dropping any submission.
   */
  public async submitToBattle(params: {
    battleId: string;
    userId: string;
    input: SubmitBattleActionRequest;
    now?: Date;
  }): Promise<SubmitBattleResult> {
    const now = params.now ?? new Date();

    const battle = await this.prisma.battle.findUnique({
      where: { id: params.battleId },
      include: { teams: true },
    });
    if (!battle) {
      throw new NotFoundError(`Battle '${params.battleId}' not found.`);
    }

    if (now < battle.startsAt) {
      throw new ValidationError("Battle train has not departed yet.");
    }

    if (now >= battle.endsAt || battle.status === "COMPLETED") {
      await this.finalizeBattle(battle.id, now);
      throw new ConflictError("Battle deadline has closed; submissions are locked.");
    }

    if (battle.status === "SCHEDULED") {
      await this.prisma.battle.updateMany({
        where: { id: battle.id, status: "SCHEDULED" },
        data: { status: "LIVE" },
      });
    }

    const user = await this.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true, sectionId: true, campusId: true, role: true },
    });
    if (!user) {
      throw new NotFoundError("Student account not found.");
    }

    const team = battle.teams.find((t) =>
      battle.battleType === "SECTION_VS_SECTION"
        ? t.sectionId !== null && t.sectionId === user.sectionId
        : t.campusId !== null && t.campusId === user.campusId,
    );
    if (!team) {
      throw new ForbiddenError("Your section or campus is not a competing team in this battle.");
    }

    const problems = parseProblems(battle.problemSetJson);
    const problem = problems.find((p) => p.id === params.input.problemId);
    if (!problem) {
      throw new ValidationError(`Problem '${params.input.problemId}' is not in this battle set.`);
    }

    const expectedXp = await this.computeProblemXp({
      ruleKey: battle.ruleKey,
      problemType: battle.problemType as BattleProblemType,
      problem,
      selectedOptionIndex: params.input.selectedOptionIndex,
      difficultyOverride: params.input.difficulty,
      userId: params.userId,
      battleId: battle.id,
    });

    const sourceType = battle.problemType === "QUIZ" ? "BATTLE_QUIZ" : "BATTLE_CODE";
    const sourceId = problem.id;

    const acquired = await this.batchWorker.backend.tryAcquireIdempotency(
      battle.id,
      params.userId,
      sourceType,
      sourceId,
    );

    if (!acquired) {
      return {
        accepted: true,
        duplicate: true,
        status: "DUPLICATE_IGNORED",
        expectedXp: 0,
        teamKey: team.teamKey,
      };
    }

    await this.batchWorker.backend.enqueueAndAccumulateLive({
      battleId: battle.id,
      battleTeamId: team.id,
      userId: params.userId,
      ruleKey: battle.ruleKey,
      sourceType,
      sourceId,
      xpAwarded: expectedXp,
      createdAtIso: now.toISOString(),
    });

    this.onBattleScoreChanged?.(battle.id);

    return {
      accepted: true,
      duplicate: false,
      status: "QUEUED",
      expectedXp,
      teamKey: team.teamKey,
    };
  }

  private async computeProblemXp(params: {
    ruleKey: string;
    problemType: BattleProblemType;
    problem: BattleProblemItem;
    selectedOptionIndex: number | undefined;
    difficultyOverride: BattleProblemItem["difficulty"] | undefined;
    userId: string;
    battleId: string;
  }): Promise<number> {
    if (params.problemType === "QUIZ") {
      if (params.selectedOptionIndex === undefined) {
        throw new ValidationError("selectedOptionIndex is required for quiz battle problems.");
      }
      if (
        params.problem.correctOptionIndex !== undefined &&
        params.selectedOptionIndex !== params.problem.correctOptionIndex
      ) {
        return 0;
      }
    }

    const dbRule: XpRuleDefinition = (await this.rulesService.getRule(params.ruleKey)) ?? {
      key: params.ruleKey,
      amount: 10,
      formula: params.problemType === "CODING" ? "DIFFICULTY:EASY=10,MEDIUM=20,HARD=40" : "FIXED",
      dailyCap: null,
      perSourceUnique: true,
      enabled: true,
    };

    const evaluationRule: XpRuleDefinition = {
      ...dbRule,
      dailyCap: null,
    };

    const difficulty = params.difficultyOverride ?? params.problem.difficulty ?? "MEDIUM";
    const payload =
      params.ruleKey === "DAILY_QUIZ"
        ? { correctCount: 1, totalQuestions: 1 }
        : params.ruleKey === "CODING_PROBLEM"
          ? { difficulty }
          : { onTime: true, present: true };

    const decision = award(
      {
        userId: params.userId,
        ruleKey: params.ruleKey,
        sourceType: "BATTLE_SUBMISSION",
        sourceId: `${params.battleId}:${params.problem.id}`,
        verifiedSource: true,
        payload,
      },
      evaluationRule,
      { actionsCompletedToday: 0, duplicateSourceExists: false },
    );

    if (!decision.awarded) {
      throw new ValidationError(`Battle XP rule rejected submission: ${decision.reason}`);
    }

    return decision.amount;
  }

  public async finalizeBattle(battleId: string, now = new Date()): Promise<boolean> {
    await this.batchWorker.flushAll(50);

    const claim = await this.prisma.battle.updateMany({
      where: { id: battleId, finalizedAt: null },
      data: { status: "COMPLETED", finalizedAt: now },
    });

    if (claim.count !== 1) {
      return false;
    }

    const [battle, submissions] = await Promise.all([
      this.prisma.battle.findUnique({
        where: { id: battleId },
        include: { teams: true },
      }),
      this.prisma.battleSubmission.findMany({
        where: { battleId },
        select: { battleTeamId: true, userId: true, xpAwarded: true },
      }),
    ]);

    if (!battle) return false;

    const teamStats = new Map<
      string,
      { totalXp: number; submissionCount: number; riders: Set<string> }
    >();
    for (const t of battle.teams) {
      teamStats.set(t.id, { totalXp: 0, submissionCount: 0, riders: new Set<string>() });
    }
    for (const sub of submissions) {
      const bucket = teamStats.get(sub.battleTeamId);
      if (!bucket) continue;
      bucket.totalXp += sub.xpAwarded;
      bucket.submissionCount += 1;
      bucket.riders.add(sub.userId);
    }

    const ranked = battle.teams
      .map((t) => {
        const st = teamStats.get(t.id) ?? {
          totalXp: 0,
          submissionCount: 0,
          riders: new Set<string>(),
        };
        const avg = computePerParticipantAvg(st.totalXp, st.riders.size);
        return { team: t, avg, ...st };
      })
      .sort((a, b) => b.avg - a.avg || b.totalXp - a.totalXp);

    const winningTeamId = ranked[0]?.team.id ?? null;

    // Award participation/victory XP via XP engine cleanly to every participant
    const participantTeamMap = new Map<string, string>();
    for (const sub of submissions) {
      participantTeamMap.set(sub.userId, sub.battleTeamId);
    }

    for (const [participantId, teamId] of participantTeamMap.entries()) {
      const bonusXp = teamId === winningTeamId ? 25 : 15;
      try {
        await this.xpLedger.awardXpForEvent({
          userId: participantId,
          ruleKey: "BATTLE_BONUS",
          sourceType: "Battle",
          sourceId: battleId,
          verifiedSource: true,
          payload: { battleBonusXp: bonusXp },
          occurredAt: now,
        });
      } catch (error: unknown) {
        if (!(error instanceof NotFoundError)) {
          this.logger?.warn({ err: error, participantId, battleId }, "Battle bonus award skipped");
        }
      }

      if (this.notificationService) {
        const winnerName = ranked[0]?.team.teamName ?? "Winning Station";
        await this.notificationService
          .dispatchNotification({
            userId: participantId,
            type: "BATTLE_COMPLETED",
            title: `Battle Result: ${battle.title}`,
            body:
              teamId === winningTeamId
                ? `Your express took 1st place (${ranked[0]?.avg} avg km/rider)! +${bonusXp} bonus km awarded.`
                : `${winnerName} led this run. Great teamwork — +${bonusXp} participation km awarded.`,
          })
          .catch(() => undefined);
      }
    }

    const finalBoard = await this.getBattleScoreboard(battleId, null, now);
    if (finalBoard) {
      this.onBattleClosed?.(battleId, finalBoard);
    }
    return true;
  }

  public async getBattleScoreboard(
    battleId: string,
    viewerUserId: string | null,
    now = new Date(),
  ): Promise<BattleScoreboardView | null> {
    const battle = await this.prisma.battle.findUnique({
      where: { id: battleId },
      include: { teams: true },
    });
    if (!battle) return null;

    const liveCounters =
      battle.status !== "COMPLETED"
        ? await this.batchWorker.backend.readLiveTeamCounters(
            battle.id,
            battle.teams.map((t) => t.id),
          )
        : new Map();

    const rawTeams: BattleTeamScoreView[] = battle.teams
      .map((t) => {
        const live = liveCounters.get(t.id);
        const totalXp = Math.max(t.totalXp, live?.totalXp ?? 0);
        const submissionCount = Math.max(t.submissionCount, live?.submissionCount ?? 0);
        const participantCount = Math.max(t.participantCount, live?.participantCount ?? 0);
        return {
          id: t.id,
          teamKey: t.teamKey,
          teamName: t.teamName,
          sectionId: t.sectionId,
          campusId: t.campusId,
          eligibleCount: t.eligibleCount,
          participantCount,
          totalXp,
          submissionCount,
          perParticipantAvg: computePerParticipantAvg(totalXp, participantCount),
          rank: 1,
          isLeading: false,
        };
      })
      .sort(
        (a, b) =>
          b.perParticipantAvg - a.perParticipantAvg ||
          b.totalXp - a.totalXp ||
          a.teamKey.localeCompare(b.teamKey),
      );

    rawTeams.forEach((team, idx) => {
      team.rank = idx + 1;
      team.isLeading = idx === 0 && team.totalXp > 0;
    });

    const [submissions, viewer] = await Promise.all([
      this.prisma.battleSubmission.findMany({
        where: { battleId },
        select: { userId: true, battleTeamId: true, xpAwarded: true },
      }),
      viewerUserId
        ? this.prisma.user.findUnique({
            where: { id: viewerUserId },
            select: { sectionId: true, campusId: true },
          })
        : Promise.resolve(null),
    ]);

    const byUser = new Map<string, { xp: number; count: number; teamId: string }>();
    for (const s of submissions) {
      const cur = byUser.get(s.userId) ?? { xp: 0, count: 0, teamId: s.battleTeamId };
      cur.xp += s.xpAwarded;
      cur.count += 1;
      byUser.set(s.userId, cur);
    }

    const topUserIds = Array.from(byUser.entries())
      .sort((a, b) => b[1].xp - a[1].xp || b[1].count - a[1].count)
      .slice(0, 5)
      .map(([id]) => id);

    const mvpUsers =
      topUserIds.length > 0
        ? await this.prisma.user.findMany({
            where: { id: { in: topUserIds } },
            select: { id: true, name: true, displayAlias: true, isAnonymous: true },
          })
        : [];
    const userMap = new Map(mvpUsers.map((u) => [u.id, u]));
    const teamMap = new Map(battle.teams.map((t) => [t.id, t]));

    const mvps: BattleMvpView[] = [];
    for (let i = 0; i < topUserIds.length; i += 1) {
      const uid = topUserIds[i];
      if (!uid) continue;
      const stats = byUser.get(uid);
      const user = userMap.get(uid);
      if (!stats || !user) continue;
      const t = teamMap.get(stats.teamId);
      const identity = sanitizeUserIdentity({
        user,
        viewerUserId,
        auditMode: false,
      });

      mvps.push({
        rank: i + 1,
        subjectKey: identity.subjectKey,
        displayName: identity.displayName,
        avatarVariant: identity.avatarVariant,
        isAnonymous: user.isAnonymous,
        isCurrentUser: identity.isCurrentUser,
        teamKey: t?.teamKey ?? "TEAM",
        teamName: t?.teamName ?? "Team",
        xpContributed: stats.xp,
        submissionsCount: stats.count,
      });
    }

    const viewerTeam = viewer
      ? battle.teams.find((t) =>
          battle.battleType === "SECTION_VS_SECTION"
            ? t.sectionId === viewer.sectionId
            : t.campusId === viewer.campusId,
        )
      : null;

    const effectiveStatus =
      battle.finalizedAt !== null || now >= battle.endsAt
        ? "COMPLETED"
        : now >= battle.startsAt
          ? "LIVE"
          : battle.status;

    return {
      id: battle.id,
      title: battle.title,
      battleType: battle.battleType as BattleTypeValue,
      status: effectiveStatus,
      problemType: battle.problemType as BattleProblemType,
      ruleKey: battle.ruleKey,
      startsAt: battle.startsAt.toISOString(),
      endsAt: battle.endsAt.toISOString(),
      finalizedAt: battle.finalizedAt?.toISOString() ?? null,
      normalizationFormulaExplanation: NORMALIZATION_EXPLANATION,
      teams: rawTeams,
      mvps,
      problems: sanitizeProblems(parseProblems(battle.problemSetJson)),
      viewerTeamKey: viewerTeam?.teamKey ?? null,
    };
  }
}
