import { Prisma, type PrismaClient } from "@prisma/client";
import {
  BadgeCriteriaSchema,
  type BadgeCriteria,
  type CreateBadgeRequest,
  type CreateQuestRequest,
} from "@studyyatra/shared";
import type { FastifyBaseLogger } from "fastify";
import { ConflictError, NotFoundError } from "../lib/errors.js";
import type { NotificationService } from "./notificationService.js";
import type { XpAwardedHookEvent, XpLedgerService } from "./xpLedgerService.js";

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function normalizeCriteria(raw: unknown): BadgeCriteria | null {
  const direct = BadgeCriteriaSchema.safeParse(raw);
  if (direct.success) {
    return direct.data;
  }
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj["minXp"] === "number" && obj["minXp"] >= 1) {
    return { type: "TOTAL_KM", minKm: Math.floor(obj["minXp"]) };
  }
  if (typeof obj["streakDays"] === "number" && obj["streakDays"] >= 1) {
    return { type: "STREAK_DAYS", minDays: Math.floor(obj["streakDays"]) };
  }
  if (typeof obj["minImprovementPct"] === "number" && obj["minImprovementPct"] >= 1) {
    return { type: "TEST_IMPROVEMENT_PCT", minDeltaPct: obj["minImprovementPct"] };
  }
  if (typeof obj["questCode"] === "string") {
    return { type: "QUEST_COMPLETION", questCode: obj["questCode"] };
  }
  return null;
}

export interface EvaluatedBadgeSummary {
  awardedBadges: { code: string; name: string; iconKey: string }[];
  completedQuests: { code: string; title: string; rewardXp: number }[];
}

export class BadgeEngine {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly notificationService: NotificationService,
    private readonly xpLedger?: XpLedgerService,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  /**
   * Event-driven handler invoked after an XpEvent has been persisted in Postgres.
   * Advances active Topic Quests and evaluates all eligible Milestone, Streak, Quest,
   * and Test-Improvement badges idempotently and safely under concurrency.
   */
  public async evaluateForXpEvent(event: XpAwardedHookEvent): Promise<EvaluatedBadgeSummary> {
    const completedQuests =
      event.ruleKey === "QUEST_REWARD" ? [] : await this.advanceMatchingQuests(event);

    const awardedBadges = await this.evaluateBadgesForUser(event.userId, event.occurredAt);

    return { awardedBadges, completedQuests };
  }

  /**
   * Evaluates all Milestone, Streak, Topic Quest, and Improvement badges for a user.
   * Safe to invoke concurrently; unique constraints on UserBadge (userId, badgeId)
   * ensure each badge and its unlock notification fire strictly once.
   */
  public async evaluateBadgesForUser(
    userId: string,
    occurredAt = new Date(),
  ): Promise<{ code: string; name: string; iconKey: string }[]> {
    const [allBadges, ownedRows] = await Promise.all([
      this.prisma.badge.findMany(),
      this.prisma.userBadge.findMany({
        where: { userId },
        select: { badgeId: true },
      }),
    ]);

    const ownedIds = new Set(ownedRows.map((r) => r.badgeId));
    const candidates = allBadges.filter((b) => !ownedIds.has(b.id));
    if (candidates.length === 0) {
      return [];
    }

    const parsedCandidates = candidates
      .map((badge) => ({
        badge,
        criteria: normalizeCriteria(badge.criteriaJson),
      }))
      .filter(
        (
          item,
        ): item is {
          badge: (typeof candidates)[number];
          criteria: BadgeCriteria;
        } => item.criteria !== null,
      );

    if (parsedCandidates.length === 0) {
      return [];
    }

    const needsTotalKm = parsedCandidates.some((c) => c.criteria.type === "TOTAL_KM");
    const needsStreak = parsedCandidates.some((c) => c.criteria.type === "STREAK_DAYS");
    const needsFreeze = parsedCandidates.some((c) => c.criteria.type === "FREEZE_USED");
    const needsRuleCounts = parsedCandidates.some((c) => c.criteria.type === "RULE_COUNT");
    const needsImprovement = parsedCandidates.some(
      (c) => c.criteria.type === "TEST_IMPROVEMENT_PCT",
    );
    const needsQuestCompletion = parsedCandidates.some(
      (c) => c.criteria.type === "QUEST_COMPLETION",
    );

    const [
      xpAggregate,
      streakRecord,
      freezeUsedCount,
      xpEventCounts,
      recentTests,
      completedQuests,
    ] = await Promise.all([
      needsTotalKm
        ? this.prisma.xpEvent.aggregate({
            where: { userId, status: "ACTIVE" },
            _sum: { amount: true },
          })
        : Promise.resolve(null),
      needsStreak ? this.prisma.streak.findUnique({ where: { userId } }) : Promise.resolve(null),
      needsFreeze
        ? this.prisma.freezeToken.count({
            where: { userId, usedAt: { not: null } },
          })
        : Promise.resolve(0),
      needsRuleCounts
        ? this.prisma.xpEvent.groupBy({
            by: ["ruleKey"],
            where: { userId, status: "ACTIVE" },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      needsImprovement
        ? this.prisma.testResult.findMany({
            where: { userId },
            orderBy: [{ testDate: "desc" }, { createdAt: "desc" }],
            take: 2,
          })
        : Promise.resolve([]),
      needsQuestCompletion
        ? this.prisma.questProgress.findMany({
            where: { userId, completed: true },
            include: { quest: { select: { code: true } } },
          })
        : Promise.resolve([]),
    ]);

    const totalKm = xpAggregate?._sum.amount ?? 0;
    const maxStreakDays = Math.max(
      streakRecord?.currentStreak ?? 0,
      streakRecord?.longestStreak ?? 0,
    );
    const ruleCountMap = new Map<string, number>();
    for (const row of xpEventCounts) {
      ruleCountMap.set(row.ruleKey, row._count._all);
    }

    const latestTest = recentTests[0];
    const previousTest = recentTests[1];
    const improvementDeltaPct =
      latestTest && previousTest ? latestTest.scorePercent - previousTest.scorePercent : null;

    const completedQuestCodes = new Set(completedQuests.map((qp) => qp.quest.code));
    const newlyAwarded: { code: string; name: string; iconKey: string }[] = [];

    for (const { badge, criteria } of parsedCandidates) {
      let qualifies = false;
      let metadata: Record<string, unknown> = { criteriaType: criteria.type };

      switch (criteria.type) {
        case "TOTAL_KM": {
          qualifies = totalKm >= criteria.minKm;
          metadata = { totalKm, targetKm: criteria.minKm };
          break;
        }
        case "STREAK_DAYS": {
          qualifies = maxStreakDays >= criteria.minDays;
          metadata = { maxStreakDays, targetDays: criteria.minDays };
          break;
        }
        case "FREEZE_USED": {
          qualifies = freezeUsedCount >= criteria.minCount;
          metadata = { freezeUsedCount, targetCount: criteria.minCount };
          break;
        }
        case "RULE_COUNT": {
          const count = ruleCountMap.get(criteria.ruleKey) ?? 0;
          qualifies = count >= criteria.minCount;
          metadata = { ruleKey: criteria.ruleKey, count, targetCount: criteria.minCount };
          break;
        }
        case "TEST_IMPROVEMENT_PCT": {
          if (improvementDeltaPct !== null && improvementDeltaPct >= criteria.minDeltaPct) {
            qualifies = true;
            metadata = {
              previousScore: previousTest?.scorePercent,
              latestScore: latestTest?.scorePercent,
              deltaPct: Number(improvementDeltaPct.toFixed(2)),
            };
          }
          break;
        }
        case "QUEST_COMPLETION": {
          if (criteria.questCode) {
            qualifies = completedQuestCodes.has(criteria.questCode);
          } else {
            qualifies = completedQuestCodes.size > 0;
          }
          metadata = { completedQuests: Array.from(completedQuestCodes) };
          break;
        }
      }

      if (!qualifies) {
        continue;
      }

      const granted = await this.grantBadgeOnce({
        userId,
        badge,
        metadata,
        awardedAt: occurredAt,
      });

      if (granted) {
        newlyAwarded.push({
          code: badge.code,
          name: badge.name,
          iconKey: badge.iconKey,
        });
      }
    }

    return newlyAwarded;
  }

  private async advanceMatchingQuests(
    event: XpAwardedHookEvent,
  ): Promise<{ code: string; title: string; rewardXp: number }[]> {
    const eventTopicId = event.payload?.topicId;

    const matchingQuests = await this.prisma.quest.findMany({
      where: {
        active: true,
        ruleKey: event.ruleKey,
        OR: [{ topicId: null }, ...(eventTopicId !== undefined ? [{ topicId: eventTopicId }] : [])],
      },
      include: { badge: true },
    });

    const completedNow: { code: string; title: string; rewardXp: number }[] = [];

    for (const quest of matchingQuests) {
      const progress = await this.prisma.questProgress.upsert({
        where: {
          userId_questId: {
            userId: event.userId,
            questId: quest.id,
          },
        },
        create: {
          userId: event.userId,
          questId: quest.id,
          currentCount: 1,
          completed: false,
        },
        update: {
          currentCount: { increment: 1 },
        },
      });

      if (progress.completed || progress.currentCount < quest.targetCount) {
        continue;
      }

      const flip = await this.prisma.questProgress.updateMany({
        where: {
          id: progress.id,
          completed: false,
        },
        data: {
          completed: true,
          completedAt: event.occurredAt,
        },
      });

      if (flip.count !== 1) {
        continue;
      }

      completedNow.push({
        code: quest.code,
        title: quest.title,
        rewardXp: quest.rewardXp,
      });

      if (quest.rewardXp > 0 && this.xpLedger) {
        try {
          await this.xpLedger.awardXpForEvent({
            userId: event.userId,
            ruleKey: "QUEST_REWARD",
            sourceType: "Quest",
            sourceId: quest.id,
            verifiedSource: true,
            payload: { questRewardXp: quest.rewardXp },
            occurredAt: event.occurredAt,
          });
        } catch (error: unknown) {
          if (!(error instanceof NotFoundError)) {
            this.logger?.warn({ err: error, questId: quest.id }, "Quest XP reward failed");
          }
        }
      }

      if (quest.badge) {
        await this.grantBadgeOnce({
          userId: event.userId,
          badge: quest.badge,
          metadata: { questCode: quest.code, questTitle: quest.title },
          awardedAt: event.occurredAt,
        });
      }

      await this.notificationService.dispatchNotification({
        userId: event.userId,
        type: "QUEST_COMPLETED",
        title: `Quest Complete: ${quest.title}`,
        body: `Awesome work! You reached ${quest.targetCount}/${quest.targetCount} milestones on "${quest.title}".`,
        sendEmail: false,
        sendTelegram: true,
      });
    }

    return completedNow;
  }

  public async grantBadgeOnce(params: {
    userId: string;
    badge: { id: string; code: string; name: string; iconKey: string; description: string };
    metadata: Record<string, unknown>;
    awardedAt?: Date;
  }): Promise<boolean> {
    try {
      await this.prisma.userBadge.create({
        data: {
          userId: params.userId,
          badgeId: params.badge.id,
          awardedAt: params.awardedAt ?? new Date(),
          metadata: params.metadata as Prisma.InputJsonValue,
        },
      });
    } catch (error: unknown) {
      if (isUniqueConstraintError(error)) {
        return false;
      }
      throw error;
    }

    await this.notificationService.dispatchNotification({
      userId: params.userId,
      type: "BADGE_UNLOCKED",
      title: `Sticker Unlocked: ${params.badge.name}!`,
      body: `${params.badge.description} Open your Sticker Book to collect and admire it.`,
      sendEmail: false,
      sendTelegram: true,
    });

    return true;
  }

  public async listBadgesForStudent(userId: string) {
    const [badges, owned] = await Promise.all([
      this.prisma.badge.findMany({ orderBy: [{ category: "asc" }, { createdAt: "asc" }] }),
      this.prisma.userBadge.findMany({
        where: { userId },
        orderBy: { awardedAt: "desc" },
      }),
    ]);

    const ownedMap = new Map(owned.map((ub) => [ub.badgeId, ub]));

    return badges.map((badge) => {
      const unlock = ownedMap.get(badge.id);
      return {
        id: badge.id,
        code: badge.code,
        name: badge.name,
        description: badge.description,
        category: badge.category,
        iconKey: badge.iconKey,
        criteria: badge.criteriaJson,
        unlocked: Boolean(unlock),
        awardedAt: unlock?.awardedAt.toISOString() ?? null,
        metadata: unlock?.metadata ?? null,
      };
    });
  }

  public async listQuestsForStudent(userId: string) {
    const [quests, progresses] = await Promise.all([
      this.prisma.quest.findMany({
        where: { active: true },
        include: {
          course: { select: { id: true, code: true, title: true } },
          topic: { select: { id: true, title: true, weekNumber: true } },
          badge: { select: { id: true, code: true, name: true, iconKey: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.questProgress.findMany({
        where: { userId },
      }),
    ]);

    const progressMap = new Map(progresses.map((p) => [p.questId, p]));

    return quests.map((quest) => {
      const p = progressMap.get(quest.id);
      return {
        id: quest.id,
        code: quest.code,
        title: quest.title,
        description: quest.description,
        ruleKey: quest.ruleKey,
        targetCount: quest.targetCount,
        rewardXp: quest.rewardXp,
        course: quest.course,
        topic: quest.topic,
        badge: quest.badge,
        currentCount: Math.min(p?.currentCount ?? 0, quest.targetCount),
        completed: p?.completed ?? false,
        completedAt: p?.completedAt?.toISOString() ?? null,
      };
    });
  }

  public async createBadge(actorId: string, input: CreateBadgeRequest) {
    const existing = await this.prisma.badge.findUnique({ where: { code: input.code } });
    if (existing) {
      throw new ConflictError(`Badge code '${input.code}' already exists`);
    }

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.badge.create({
        data: {
          code: input.code,
          name: input.name,
          description: input.description,
          category: input.category,
          iconKey: input.iconKey,
          criteriaJson: input.criteria as Prisma.InputJsonValue,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: "BADGE_CREATED",
          entityType: "Badge",
          entityId: created.id,
          metadata: { code: created.code, category: created.category },
        },
      });

      return created;
    });
  }

  public async createQuest(actorId: string, input: CreateQuestRequest) {
    const existing = await this.prisma.quest.findUnique({ where: { code: input.code } });
    if (existing) {
      throw new ConflictError(`Quest code '${input.code}' already exists`);
    }

    const course = await this.prisma.course.findUnique({ where: { id: input.courseId } });
    if (!course) {
      throw new NotFoundError(`Course '${input.courseId}' not found`);
    }

    if (input.topicId) {
      const topic = await this.prisma.topic.findUnique({ where: { id: input.topicId } });
      if (!topic || topic.courseId !== input.courseId) {
        throw new NotFoundError(`Topic '${input.topicId}' not found in course '${course.code}'`);
      }
    }

    if (input.badgeId) {
      const badge = await this.prisma.badge.findUnique({ where: { id: input.badgeId } });
      if (!badge) {
        throw new NotFoundError(`Badge '${input.badgeId}' not found`);
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.quest.create({
        data: {
          code: input.code,
          courseId: input.courseId,
          ...(input.topicId !== undefined ? { topicId: input.topicId } : {}),
          ruleKey: input.ruleKey,
          ...(input.badgeId !== undefined ? { badgeId: input.badgeId } : {}),
          title: input.title,
          description: input.description,
          targetCount: input.targetCount,
          rewardXp: input.rewardXp,
          active: input.active,
        },
        include: {
          course: { select: { id: true, code: true, title: true } },
          topic: { select: { id: true, title: true, weekNumber: true } },
          badge: { select: { id: true, code: true, name: true, iconKey: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: "QUEST_CREATED",
          entityType: "Quest",
          entityId: created.id,
          metadata: { code: created.code, courseId: created.courseId, ruleKey: created.ruleKey },
        },
      });

      return created;
    });
  }
}
