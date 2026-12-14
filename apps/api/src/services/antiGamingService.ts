import { Prisma, type PrismaClient } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";
import { RateLimitedError } from "../lib/errors.js";
import type { RateLimitStore } from "./rateLimiter.js";
import { addDaysToDateKey, toLocalDateKey } from "./streakService.js";

const KEYWORDS = new Set([
  "def",
  "return",
  "for",
  "in",
  "if",
  "else",
  "elif",
  "while",
  "class",
  "import",
  "from",
  "range",
  "len",
  "const",
  "let",
  "var",
  "function",
  "true",
  "false",
  "null",
  "none",
  "and",
  "or",
  "not",
  "int",
  "str",
  "list",
  "dict",
  "set",
]);

function stripCommentsAndNormalize(input: string): string {
  return input
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/.*$/gm, " ")
    .replace(/#.*$/gm, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeAlphaNormalized(cleaned: string): string[] {
  const rawTokens = cleaned.match(/[a-z_][a-z0-9_]*|[0-9]+|[+\-*/=<>!]+|[()[\]{}:.,;]/g) ?? [];
  const varMap = new Map<string, string>();
  return rawTokens.map((tok) => {
    if (/^[a-z_][a-z0-9_]*$/.test(tok) && !KEYWORDS.has(tok)) {
      let mapped = varMap.get(tok);
      if (!mapped) {
        mapped = `v${varMap.size}`;
        varMap.set(tok, mapped);
      }
      return mapped;
    }
    return tok;
  });
}

function buildShingles(tokens: readonly string[], n: number): Set<string> {
  const set = new Set<string>();
  if (tokens.length === 0) return set;
  if (tokens.length <= n) {
    set.add(tokens.join(" "));
    return set;
  }
  for (let i = 0; i <= tokens.length - n; i += 1) {
    set.add(tokens.slice(i, i + n).join(" "));
  }
  return set;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Computes structural + alpha-normalized n-gram similarity in [0, 1] between two code or text answers.
 */
export function computeTextCodeSimilarity(sourceA: string, sourceB: string): number {
  const cleanA = stripCommentsAndNormalize(sourceA);
  const cleanB = stripCommentsAndNormalize(sourceB);
  if (cleanA.length === 0 || cleanB.length === 0) return 0;
  if (cleanA === cleanB) return 1;

  const rawTokensA = cleanA.match(/[a-z_][a-z0-9_]*|[0-9]+|[^\s]/g) ?? [];
  const rawTokensB = cleanB.match(/[a-z_][a-z0-9_]*|[0-9]+|[^\s]/g) ?? [];
  const rawSim = jaccardSimilarity(buildShingles(rawTokensA, 3), buildShingles(rawTokensB, 3));

  const normTokensA = tokenizeAlphaNormalized(cleanA);
  const normTokensB = tokenizeAlphaNormalized(cleanB);
  const normSim = jaccardSimilarity(buildShingles(normTokensA, 3), buildShingles(normTokensB, 3));

  return Number(Math.max(rawSim, normSim).toFixed(4));
}

export class AntiGamingService {
  public static readonly MIN_PLAUSIBLE_RESPONSE_MS = 2000;
  public static readonly COPY_PASTE_SIMILARITY_THRESHOLD = 0.8;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly rateLimiter: RateLimitStore,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  public async checkQuizSpamRateLimit(params: {
    userId: string;
    ip: string;
    deviceFingerprint: string;
    action: "start" | "answer";
  }): Promise<void> {
    const windowSec = 60;
    const checks = [
      { key: `sy:rl:quiz:${params.action}:user:${params.userId}`, max: 12, label: "user" },
      { key: `sy:rl:quiz:${params.action}:ip:${params.ip}`, max: 30, label: "ip" },
      {
        key: `sy:rl:quiz:${params.action}:dev:${params.deviceFingerprint}`,
        max: 18,
        label: "device",
      },
    ];

    for (const check of checks) {
      const res = await this.rateLimiter.consumeRateLimit(check.key, check.max, windowSec);
      if (!res.allowed) {
        await this.recordFlagAndAudit({
          flagType: "QUIZ_SPAM",
          severity: "MEDIUM",
          userId: params.userId,
          targetEntityType: "QuizEndpoint",
          targetEntityId: params.action,
          summary: `Quiz ${params.action} rate limit tripped on ${check.label} dimension.`,
          evidence: {
            dimension: check.label,
            ip: params.ip,
            deviceFingerprint: params.deviceFingerprint,
          },
          auditAction: "ANTI_GAMING_QUIZ_SPAM",
        });
        throw new RateLimitedError(res.retryAfterSeconds, "Too many quiz requests; slow down.");
      }
    }
  }

  public async evaluateQuizResponseAnomaly(params: {
    userId: string;
    attemptId: string;
    questionId: string;
    responseTimeMs: number;
    copyPasteDetected: boolean;
  }): Promise<{ flagged: boolean; reasons: string[] }> {
    const reasons: string[] = [];
    if (params.responseTimeMs < AntiGamingService.MIN_PLAUSIBLE_RESPONSE_MS) {
      reasons.push("FAST_RESPONSE");
    }
    if (params.copyPasteDetected) {
      reasons.push("COPY_PASTE_TELEMETRY");
    }
    if (reasons.length === 0) {
      return { flagged: false, reasons: [] };
    }

    await this.recordFlagAndAudit({
      flagType: reasons[0] === "FAST_RESPONSE" ? "FAST_RESPONSE" : "COPY_PASTE",
      severity: "MEDIUM",
      userId: params.userId,
      targetEntityType: "QuizAttempt",
      targetEntityId: params.attemptId,
      summary: `Quiz response anomaly (${reasons.join(", ")}) at ${params.responseTimeMs}ms on question ${params.questionId}.`,
      evidence: params,
      auditAction: "ANTI_GAMING_QUIZ_ANOMALY",
    });

    return { flagged: true, reasons };
  }

  public async evaluateAndStoreCodeAnswer(params: {
    userId: string;
    questionKey: string;
    rawText: string;
    threshold?: number;
  }): Promise<{
    submissionId: string;
    flagged: boolean;
    maxSimilarity: number;
    matchedUserIds: string[];
  }> {
    const threshold = params.threshold ?? AntiGamingService.COPY_PASTE_SIMILARITY_THRESHOLD;
    const priorSubmissions = await this.prisma.codeAnswerSubmission.findMany({
      where: {
        questionKey: params.questionKey,
        userId: { not: params.userId },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    let maxSimilarity = 0;
    const matchedUsers = new Set<string>();
    const matchedSubmissionIds: string[] = [];

    for (const prior of priorSubmissions) {
      const sim = computeTextCodeSimilarity(params.rawText, prior.rawText);
      if (sim > maxSimilarity) maxSimilarity = sim;
      if (sim >= threshold) {
        matchedUsers.add(prior.userId);
        matchedSubmissionIds.push(prior.id);
      }
    }

    const flagged = matchedUsers.size > 0;
    const created = await this.prisma.codeAnswerSubmission.create({
      data: {
        userId: params.userId,
        questionKey: params.questionKey,
        rawText: params.rawText,
        similarityFlagged: flagged,
      },
    });

    if (flagged) {
      const peerIds = Array.from(matchedUsers);
      await this.recordFlagAndAudit({
        flagType: "COPY_PASTE_SIMILARITY",
        severity: "HIGH",
        userId: params.userId,
        relatedUserIds: [params.userId, ...peerIds],
        targetEntityType: "CodeAnswerSubmission",
        targetEntityId: created.id,
        similarityScore: maxSimilarity,
        summary: `High code/text similarity (${Math.round(maxSimilarity * 100)}%) on ${params.questionKey} across ${peerIds.length + 1} students.`,
        evidence: {
          questionKey: params.questionKey,
          similarityScore: maxSimilarity,
          matchedSubmissionIds,
        },
        auditAction: "ANTI_GAMING_COPY_PASTE",
      });
    }

    return {
      submissionId: created.id,
      flagged,
      maxSimilarity,
      matchedUserIds: Array.from(matchedUsers),
    };
  }

  public async detectAnswerSharingClusters(params?: {
    questionId?: string;
    windowMs?: number;
    minClusterSize?: number;
  }): Promise<{
    clustersDetected: number;
    flaggedClusters: {
      questionId: string;
      selectedIndex: number;
      userIds: string[];
      timeSpreadMs: number;
    }[];
  }> {
    const windowMs = params?.windowMs ?? 60_000;
    const minClusterSize = params?.minClusterSize ?? 3;

    const wrongAnswers = await this.prisma.quizAnswer.findMany({
      where: {
        isCorrect: false,
        ...(params?.questionId ? { questionId: params.questionId } : {}),
      },
      orderBy: { answeredAt: "asc" },
    });

    const groups = new Map<string, typeof wrongAnswers>();
    for (const ans of wrongAnswers) {
      const key = `${ans.questionId}::${ans.selectedIndex}`;
      const list = groups.get(key) ?? [];
      list.push(ans);
      groups.set(key, list);
    }

    const flaggedClusters: {
      questionId: string;
      selectedIndex: number;
      userIds: string[];
      timeSpreadMs: number;
    }[] = [];

    for (const [key, list] of groups.entries()) {
      if (list.length < minClusterSize) continue;
      let left = 0;
      const maximalClusters: {
        questionId: string;
        selectedIndex: number;
        userIds: string[];
        timeSpreadMs: number;
      }[] = [];

      for (let right = 0; right < list.length; right += 1) {
        const rightItem = list[right];
        if (!rightItem) continue;
        while (
          list[left] &&
          rightItem.answeredAt.getTime() - list[left]!.answeredAt.getTime() > windowMs
        ) {
          left += 1;
        }

        const windowSlice = list.slice(left, right + 1);
        const distinctUsers = Array.from(new Set(windowSlice.map((a) => a.userId)));
        if (distinctUsers.length >= minClusterSize) {
          const timeSpreadMs =
            rightItem.answeredAt.getTime() - (windowSlice[0]?.answeredAt.getTime() ?? 0);
          const [questionId = "", idxStr = "0"] = key.split("::");
          const selectedIndex = Number.parseInt(idxStr, 10) || 0;

          const prev = maximalClusters[maximalClusters.length - 1];
          if (
            prev &&
            prev.questionId === questionId &&
            prev.selectedIndex === selectedIndex &&
            prev.userIds.every((u) => distinctUsers.includes(u))
          ) {
            // Merge superset cluster instead of double-flagging prefixes
            prev.userIds = distinctUsers;
            prev.timeSpreadMs = timeSpreadMs;
          } else {
            maximalClusters.push({
              questionId,
              selectedIndex,
              userIds: distinctUsers,
              timeSpreadMs,
            });
          }
        }
      }

      for (const cluster of maximalClusters) {
        flaggedClusters.push(cluster);
        await this.recordFlagAndAudit({
          flagType: "ANSWER_SHARING_CLUSTER",
          severity: "HIGH",
          userId: cluster.userIds[0] ?? null,
          relatedUserIds: cluster.userIds,
          targetEntityType: "Question",
          targetEntityId: cluster.questionId,
          summary: `Detected cluster of ${cluster.userIds.length} students selecting identical wrong option #${cluster.selectedIndex} within ${Math.round(cluster.timeSpreadMs / 1000)}s.`,
          evidence: cluster,
          auditAction: "ANTI_GAMING_ANSWER_SHARING",
        });
      }
    }

    return {
      clustersDetected: flaggedClusters.length,
      flaggedClusters,
    };
  }

  /**
   * Statistical anomaly detector comparing each student's today XP against both:
   * - their own 14-day daily XP baseline (self z-score)
   * - the active cohort's daily XP distribution (cohort z-score)
   */
  public async detectXpSpikes(params?: {
    referenceDate?: Date;
    minSpikeXp?: number;
    zThreshold?: number;
    timeZone?: string;
  }): Promise<{
    spikesDetected: number;
    flaggedStudents: {
      userId: string;
      todayXp: number;
      selfMean: number;
      selfZScore: number;
      cohortMean: number;
      cohortZScore: number;
    }[];
  }> {
    const refDate = params?.referenceDate ?? new Date();
    const tz = params?.timeZone ?? "Asia/Kolkata";
    const todayKey = toLocalDateKey(refDate, tz);
    const earliestKey = addDaysToDateKey(todayKey, -15);
    const minSpikeXp = params?.minSpikeXp ?? 120;
    const zThreshold = params?.zThreshold ?? 2.5;

    const events = await this.prisma.xpEvent.findMany({
      where: {
        status: "ACTIVE",
        createdAt: {
          gte: new Date(`${earliestKey}T00:00:00.000Z`),
          lte: refDate,
        },
      },
      select: { userId: true, amount: true, createdAt: true },
    });

    const dailyMapByUser = new Map<string, Map<string, number>>();
    for (const ev of events) {
      const dKey = toLocalDateKey(ev.createdAt, tz);
      const userDays = dailyMapByUser.get(ev.userId) ?? new Map<string, number>();
      userDays.set(dKey, (userDays.get(dKey) ?? 0) + ev.amount);
      dailyMapByUser.set(ev.userId, userDays);
    }

    const todayCohortValues: number[] = [];
    for (const userDays of dailyMapByUser.values()) {
      const val = userDays.get(todayKey);
      if (val !== undefined && val > 0) todayCohortValues.push(val);
    }

    if (todayCohortValues.length === 0) {
      return { spikesDetected: 0, flaggedStudents: [] };
    }

    const cohortMean = todayCohortValues.reduce((s, v) => s + v, 0) / todayCohortValues.length;
    const cohortVariance =
      todayCohortValues.reduce((s, v) => s + (v - cohortMean) ** 2, 0) / todayCohortValues.length;
    const cohortStdDev = Math.sqrt(cohortVariance);

    const flaggedStudents: {
      userId: string;
      todayXp: number;
      selfMean: number;
      selfZScore: number;
      cohortMean: number;
      cohortZScore: number;
    }[] = [];

    for (const [userId, userDays] of dailyMapByUser.entries()) {
      const todayXp = userDays.get(todayKey) ?? 0;
      if (todayXp < minSpikeXp) continue;

      const prior14Values: number[] = [];
      for (let d = 1; d <= 14; d += 1) {
        const dk = addDaysToDateKey(todayKey, -d);
        prior14Values.push(userDays.get(dk) ?? 0);
      }
      const selfMean = prior14Values.reduce((s, v) => s + v, 0) / prior14Values.length;
      const selfVar =
        prior14Values.reduce((s, v) => s + (v - selfMean) ** 2, 0) / prior14Values.length;
      const selfStdDev = Math.sqrt(selfVar);

      const selfZScore = Number(((todayXp - selfMean) / Math.max(selfStdDev, 15)).toFixed(2));
      const cohortZScore = Number(((todayXp - cohortMean) / Math.max(cohortStdDev, 20)).toFixed(2));

      if (selfZScore >= zThreshold || cohortZScore >= zThreshold) {
        const existingFlag = await this.prisma.integrityFlag.findFirst({
          where: { userId, flagType: "XP_SPIKE", localDateKey: todayKey },
          select: { id: true },
        });
        if (!existingFlag) {
          const maxZ = Math.max(selfZScore, cohortZScore);
          await this.recordFlagAndAudit({
            flagType: "XP_SPIKE",
            severity: "HIGH",
            userId,
            targetEntityType: "DailyXpTotal",
            targetEntityId: `${userId}:${todayKey}`,
            zScore: maxZ,
            localDateKey: todayKey,
            summary: `Anomalous daily XP spike (${todayXp} km vs 14d baseline ${selfMean.toFixed(1)} km, z=${selfZScore}, cohort z=${cohortZScore}).`,
            evidence: { todayXp, selfMean, selfZScore, cohortMean, cohortZScore },
            auditAction: "ANTI_GAMING_XP_SPIKE",
          });
        }

        flaggedStudents.push({
          userId,
          todayXp,
          selfMean: Number(selfMean.toFixed(2)),
          selfZScore,
          cohortMean: Number(cohortMean.toFixed(2)),
          cohortZScore,
        });
      }
    }

    return {
      spikesDetected: flaggedStudents.length,
      flaggedStudents,
    };
  }

  public async recordFlagAndAudit(params: {
    flagType: string;
    severity: "LOW" | "MEDIUM" | "HIGH";
    userId: string | null;
    relatedUserIds?: string[];
    targetEntityType: string;
    targetEntityId: string;
    similarityScore?: number;
    zScore?: number;
    localDateKey?: string;
    summary: string;
    evidence?: unknown;
    auditAction: string;
  }) {
    const [flag] = await this.prisma.$transaction(async (tx) => {
      const createdFlag = await tx.integrityFlag.create({
        data: {
          flagType: params.flagType,
          severity: params.severity,
          status: "OPEN",
          ...(params.userId !== null ? { userId: params.userId } : {}),
          ...(params.relatedUserIds !== undefined
            ? { relatedUserIdsJson: params.relatedUserIds as Prisma.InputJsonValue }
            : {}),
          targetEntityType: params.targetEntityType,
          targetEntityId: params.targetEntityId,
          ...(params.similarityScore !== undefined
            ? { similarityScore: params.similarityScore }
            : {}),
          ...(params.zScore !== undefined ? { zScore: params.zScore } : {}),
          ...(params.localDateKey !== undefined ? { localDateKey: params.localDateKey } : {}),
          summary: params.summary,
          ...(params.evidence !== undefined
            ? { evidenceJson: params.evidence as Prisma.InputJsonValue }
            : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: params.userId,
          action: params.auditAction,
          entityType: params.targetEntityType,
          entityId: params.targetEntityId,
          reason: params.summary,
          ...(params.evidence !== undefined
            ? { metadata: params.evidence as Prisma.InputJsonValue }
            : {}),
        },
      });

      return [createdFlag];
    });

    this.logger?.warn({ flagId: flag.id, flagType: params.flagType }, "Anti-gaming alert recorded");
    return flag;
  }

  public async getAdminAuditQueue() {
    const [flags, auditLogs, pendingCoding] = await Promise.all([
      this.prisma.integrityFlag.findMany({
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        take: 100,
        include: {
          user: { select: { id: true, name: true, email: true, displayAlias: true } },
        },
      }),
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      this.prisma.codingSubmission.findMany({
        where: { verified: false },
        orderBy: { submittedAt: "desc" },
        take: 50,
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      }),
    ]);

    return { flags, auditLogs, pendingCoding };
  }

  public async resolveFlag(params: {
    flagId: string;
    reviewerId: string;
    status: "REVIEWED" | "DISMISSED" | "VOIDED";
    resolutionNote: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.integrityFlag.update({
        where: { id: params.flagId },
        data: {
          status: params.status,
          reviewedById: params.reviewerId,
          resolutionNote: params.resolutionNote,
          resolvedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: params.reviewerId,
          action: "INTEGRITY_FLAG_RESOLVED",
          entityType: "IntegrityFlag",
          entityId: updated.id,
          reason: params.resolutionNote,
          metadata: { status: params.status, flagType: updated.flagType },
        },
      });

      return updated;
    });
  }
}
