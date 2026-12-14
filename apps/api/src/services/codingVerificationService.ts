import { randomBytes } from "node:crypto";
import { Prisma, type CodingPlatform, type Difficulty, type PrismaClient } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../lib/errors.js";
import type { AntiGamingService } from "./antiGamingService.js";
import type { XpLedgerService } from "./xpLedgerService.js";

export class PlatformApiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlatformApiUnavailableError";
  }
}

export interface CodingPlatformClient {
  fetchBioText(platform: CodingPlatform, handle: string): Promise<string>;
  verifyProblemSolved(
    platform: CodingPlatform,
    handle: string,
    externalProblemId: string,
  ): Promise<{ solved: boolean; submissionUrl?: string }>;
}

export class HttpCodingPlatformClient implements CodingPlatformClient {
  private readonly timeoutMs = 4500;

  public async fetchBioText(platform: CodingPlatform, handle: string): Promise<string> {
    try {
      if (platform === "GITHUB") {
        const res = await fetch(`https://api.github.com/users/${encodeURIComponent(handle)}`, {
          headers: {
            "User-Agent": "StudyYatra-Verifier/1.0",
            Accept: "application/vnd.github+json",
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!res.ok) {
          throw new PlatformApiUnavailableError(`GitHub API HTTP ${res.status}`);
        }
        const json = (await res.json()) as { bio?: string | null; name?: string | null };
        return `${json.bio ?? ""} ${json.name ?? ""}`.trim();
      }

      if (platform === "CODEFORCES") {
        const res = await fetch(
          `https://codeforces.com/api/user.info?handles=${encodeURIComponent(handle)}`,
          { signal: AbortSignal.timeout(this.timeoutMs) },
        );
        if (!res.ok) {
          throw new PlatformApiUnavailableError(`Codeforces API HTTP ${res.status}`);
        }
        const json = (await res.json()) as {
          status: string;
          result?: { firstName?: string; lastName?: string; organization?: string }[];
        };
        const u = json.result?.[0];
        return `${u?.firstName ?? ""} ${u?.lastName ?? ""} ${u?.organization ?? ""}`.trim();
      }

      // LEETCODE GraphQL public profile bio
      const res = await fetch("https://leetcode.com/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query:
            "query getUserProfile($username: String!) { matchedUser(username: $username) { profile { aboutMe realName } } }",
          variables: { username: handle },
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!res.ok) {
        throw new PlatformApiUnavailableError(`LeetCode API HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        data?: {
          matchedUser?: { profile?: { aboutMe?: string; realName?: string } | null } | null;
        };
      };
      const prof = json.data?.matchedUser?.profile;
      return `${prof?.aboutMe ?? ""} ${prof?.realName ?? ""}`.trim();
    } catch (error: unknown) {
      if (error instanceof PlatformApiUnavailableError) throw error;
      throw new PlatformApiUnavailableError(
        `Platform API unavailable for ${platform}: ${error instanceof Error ? error.message : "network error"}`,
      );
    }
  }

  public async verifyProblemSolved(
    platform: CodingPlatform,
    handle: string,
    externalProblemId: string,
  ): Promise<{ solved: boolean; submissionUrl?: string }> {
    try {
      if (platform === "CODEFORCES") {
        const res = await fetch(
          `https://codeforces.com/api/user.status?handle=${encodeURIComponent(handle)}&from=1&count=100`,
          { signal: AbortSignal.timeout(this.timeoutMs) },
        );
        if (!res.ok) {
          throw new PlatformApiUnavailableError(`Codeforces status HTTP ${res.status}`);
        }
        const json = (await res.json()) as {
          result?: {
            id: number;
            verdict?: string;
            problem?: { contestId?: number; index?: string };
          }[];
        };
        const normalizedTarget = externalProblemId.toLowerCase();
        const hit = json.result?.find(
          (sub) =>
            sub.verdict === "OK" &&
            `${sub.problem?.contestId ?? ""}${sub.problem?.index ?? ""}`.toLowerCase() ===
              normalizedTarget,
        );
        return hit
          ? {
              solved: true,
              submissionUrl: `https://codeforces.com/contest/${hit.problem?.contestId ?? ""}/submission/${hit.id}`,
            }
          : { solved: false };
      }

      if (platform === "LEETCODE") {
        const res = await fetch("https://leetcode.com/graphql", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query:
              "query recentAcSubmissions($username: String!, $limit: Int!) { recentAcSubmissionList(username: $username, limit: $limit) { id titleSlug } }",
            variables: { username: handle, limit: 25 },
          }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!res.ok) {
          throw new PlatformApiUnavailableError(`LeetCode submissions HTTP ${res.status}`);
        }
        const json = (await res.json()) as {
          data?: { recentAcSubmissionList?: { id: string; titleSlug: string }[] };
        };
        const hit = json.data?.recentAcSubmissionList?.find(
          (item) => item.titleSlug.toLowerCase() === externalProblemId.toLowerCase(),
        );
        return hit
          ? {
              solved: true,
              submissionUrl: `https://leetcode.com/submissions/detail/${hit.id}/`,
            }
          : { solved: false };
      }

      // GITHUB: match repository/commit activity containing externalProblemId slug
      const res = await fetch(
        `https://api.github.com/users/${encodeURIComponent(handle)}/events/public`,
        {
          headers: { "User-Agent": "StudyYatra-Verifier/1.0" },
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
      if (!res.ok) {
        throw new PlatformApiUnavailableError(`GitHub events HTTP ${res.status}`);
      }
      const events = (await res.json()) as {
        type?: string;
        repo?: { name?: string };
        payload?: { commits?: { sha?: string; message?: string }[] };
      }[];
      const needle = externalProblemId.toLowerCase();
      for (const ev of events) {
        if (ev.type !== "PushEvent") continue;
        const commit = ev.payload?.commits?.find(
          (c) =>
            (c.message ?? "").toLowerCase().includes(needle) ||
            (c.sha ?? "").toLowerCase().startsWith(needle),
        );
        if (commit) {
          return {
            solved: true,
            submissionUrl: `https://github.com/${ev.repo?.name ?? handle}/commit/${commit.sha ?? ""}`,
          };
        }
      }
      return { solved: false };
    } catch (error: unknown) {
      if (error instanceof PlatformApiUnavailableError) throw error;
      throw new PlatformApiUnavailableError(
        `Platform API unavailable for ${platform}: ${error instanceof Error ? error.message : "network error"}`,
      );
    }
  }
}

export class CodingVerificationService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly platformClient: CodingPlatformClient,
    private readonly xpLedger: XpLedgerService,
    private readonly antiGaming: AntiGamingService,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  public async requestOwnershipToken(params: {
    userId: string;
    platform: CodingPlatform;
    handle: string;
  }) {
    const normalizedHandle = params.handle.trim();
    const takenByOther = await this.prisma.codingProfile.findUnique({
      where: {
        platform_handle: { platform: params.platform, handle: normalizedHandle },
      },
    });
    if (takenByOther && takenByOther.userId !== params.userId) {
      await this.antiGaming.recordFlagAndAudit({
        flagType: "HANDLE_SHARING_ATTEMPT",
        severity: "HIGH",
        userId: params.userId,
        relatedUserIds: [params.userId, takenByOther.userId],
        targetEntityType: "CodingProfile",
        targetEntityId: `${params.platform}:${normalizedHandle}`,
        summary: `Attempted to claim ${params.platform} handle '${normalizedHandle}' already linked to another student.`,
        auditAction: "ANTI_GAMING_HANDLE_CONFLICT",
      });
      throw new ConflictError(`Handle '${normalizedHandle}' is already linked to another account.`);
    }

    const token = `sy-verify-${randomBytes(6).toString("hex")}`;
    return this.prisma.codingProfile.upsert({
      where: {
        userId_platform: { userId: params.userId, platform: params.platform },
      },
      update: {
        handle: normalizedHandle,
        verificationToken: token,
        verifiedAt: null,
      },
      create: {
        userId: params.userId,
        platform: params.platform,
        handle: normalizedHandle,
        verificationToken: token,
      },
    });
  }

  public async verifyOwnership(params: { userId: string; platform: CodingPlatform }) {
    const profile = await this.prisma.codingProfile.findUnique({
      where: {
        userId_platform: { userId: params.userId, platform: params.platform },
      },
    });
    if (!profile) {
      throw new NotFoundError(`No ${params.platform} handle registered for verification.`);
    }

    const bioText = await this.platformClient.fetchBioText(params.platform, profile.handle);
    if (!bioText.includes(profile.verificationToken)) {
      await this.antiGaming.recordFlagAndAudit({
        flagType: "BIO_TOKEN_MISMATCH",
        severity: "MEDIUM",
        userId: params.userId,
        targetEntityType: "CodingProfile",
        targetEntityId: `${params.platform}:${profile.handle}`,
        summary: `Profile bio for ${params.platform}:${profile.handle} did not contain ownership token.`,
        auditAction: "ANTI_GAMING_BIO_MISMATCH",
      });
      throw new ForbiddenError(
        `Verification token '${profile.verificationToken}' was not found in your ${params.platform} bio.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const verified = await tx.codingProfile.update({
        where: { id: profile.id },
        data: { verifiedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          actorId: params.userId,
          action: "CODING_PROFILE_VERIFIED",
          entityType: "CodingProfile",
          entityId: verified.id,
          metadata: { platform: verified.platform, handle: verified.handle },
        },
      });

      return verified;
    });
  }

  public async submitVerifiedSolve(params: {
    userId: string;
    platform: CodingPlatform;
    externalProblemId: string;
    problemTitle: string;
    difficulty: Difficulty;
    submissionUrl?: string;
    codeSnippet?: string;
    topicId?: string;
    occurredAt?: Date;
  }): Promise<{
    status: "VERIFIED" | "PENDING_FACULTY_VERIFICATION" | "DAILY_CAP_REACHED";
    xpAwarded: number;
    submissionId: string;
    reason: string;
  }> {
    const profile = await this.prisma.codingProfile.findUnique({
      where: {
        userId_platform: { userId: params.userId, platform: params.platform },
      },
    });
    if (!profile || !profile.verifiedAt) {
      throw new ForbiddenError(
        `You must verify ownership of your ${params.platform} handle with a bio token first.`,
      );
    }

    const dup = await this.prisma.codingSubmission.findUnique({
      where: {
        userId_platform_externalProblemId: {
          userId: params.userId,
          platform: params.platform,
          externalProblemId: params.externalProblemId,
        },
      },
    });
    if (dup) {
      await this.antiGaming.recordFlagAndAudit({
        flagType: "DUPLICATE_CODING_CLAIM",
        severity: "LOW",
        userId: params.userId,
        targetEntityType: "CodingSubmission",
        targetEntityId: dup.id,
        summary: `Duplicate coding solve claim blocked for ${params.platform}:${params.externalProblemId}.`,
        auditAction: "ANTI_GAMING_DUPLICATE_CODING",
      });
      throw new ConflictError(`Problem '${params.externalProblemId}' has already been claimed.`);
    }

    let apiVerified = false;
    let resolvedUrl = params.submissionUrl;

    try {
      const check = await this.platformClient.verifyProblemSolved(
        params.platform,
        profile.handle,
        params.externalProblemId,
      );
      if (!check.solved) {
        await this.antiGaming.recordFlagAndAudit({
          flagType: "FAKE_CODING_CLAIM",
          severity: "HIGH",
          userId: params.userId,
          targetEntityType: "CodingProblemClaim",
          targetEntityId: `${params.platform}:${params.externalProblemId}`,
          summary: `Rejected fake/unsolved ${params.platform} claim '${params.externalProblemId}' for handle ${profile.handle}.`,
          auditAction: "ANTI_GAMING_FAKE_CODING",
        });
        throw new ValidationError(
          `Problem '${params.externalProblemId}' is not solved on ${params.platform} handle '${profile.handle}'.`,
        );
      }
      apiVerified = true;
      resolvedUrl = check.submissionUrl ?? resolvedUrl;
    } catch (error: unknown) {
      if (!(error instanceof PlatformApiUnavailableError)) {
        throw error;
      }
      this.logger?.warn(
        { err: error, platform: params.platform },
        "Coding platform API unavailable; falling back to faculty manual verification",
      );
    }

    let submission;
    try {
      submission = await this.prisma.codingSubmission.create({
        data: {
          userId: params.userId,
          platform: params.platform,
          externalProblemId: params.externalProblemId,
          problemTitle: params.problemTitle,
          difficulty: params.difficulty,
          ...(resolvedUrl !== undefined ? { submissionUrl: resolvedUrl } : {}),
          verified: apiVerified,
          submittedAt: params.occurredAt ?? new Date(),
        },
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictError(`Problem '${params.externalProblemId}' has already been claimed.`);
      }
      throw error;
    }

    if (params.codeSnippet && params.codeSnippet.trim().length >= 5) {
      await this.antiGaming.evaluateAndStoreCodeAnswer({
        userId: params.userId,
        questionKey: `${params.platform}:${params.externalProblemId}`,
        rawText: params.codeSnippet,
      });
    }

    if (!apiVerified) {
      await this.prisma.auditLog.create({
        data: {
          actorId: params.userId,
          action: "CODING_QUEUED_MANUAL_VERIFY",
          entityType: "CodingSubmission",
          entityId: submission.id,
          reason: "Platform API unreachable; queued for faculty manual verification.",
        },
      });
      return {
        status: "PENDING_FACULTY_VERIFICATION",
        xpAwarded: 0,
        submissionId: submission.id,
        reason: "Platform API unreachable — queued for faculty-verified approval.",
      };
    }

    const awardRes = await this.xpLedger.awardXpForEvent({
      userId: params.userId,
      ruleKey: "CODING_PROBLEM",
      sourceType: "CODING_SUBMISSION",
      sourceId: submission.id,
      verifiedSource: true,
      payload: {
        difficulty: params.difficulty,
        ...(params.topicId !== undefined ? { topicId: params.topicId } : {}),
      },
      ...(params.occurredAt !== undefined ? { occurredAt: params.occurredAt } : {}),
    });

    if (!awardRes.awarded) {
      await this.prisma.auditLog.create({
        data: {
          actorId: params.userId,
          action: "CODING_DAILY_CAP_BLOCKED",
          entityType: "CodingSubmission",
          entityId: submission.id,
          reason: `Daily 10-problem XP cap reached (${awardRes.reason}).`,
        },
      });
      return {
        status: "DAILY_CAP_REACHED",
        xpAwarded: 0,
        submissionId: submission.id,
        reason: awardRes.reason,
      };
    }

    return {
      status: "VERIFIED",
      xpAwarded: awardRes.amount,
      submissionId: submission.id,
      reason: awardRes.reason,
    };
  }

  public async approveManualSubmission(params: {
    submissionId: string;
    facultyId: string;
  }): Promise<{ xpAwarded: number }> {
    const existing = await this.prisma.codingSubmission.findUnique({
      where: { id: params.submissionId },
    });
    if (!existing) {
      throw new NotFoundError(`Coding submission '${params.submissionId}' not found.`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.codingSubmission.update({
        where: { id: existing.id },
        data: { verified: true },
      });

      await tx.auditLog.create({
        data: {
          actorId: params.facultyId,
          action: "CODING_MANUALLY_VERIFIED",
          entityType: "CodingSubmission",
          entityId: existing.id,
          metadata: { studentId: existing.userId, platform: existing.platform },
        },
      });
    });

    const awardRes = await this.xpLedger.awardXpForEvent({
      userId: existing.userId,
      ruleKey: "CODING_PROBLEM",
      sourceType: "CODING_SUBMISSION",
      sourceId: existing.id,
      verifiedSource: true,
      payload: { difficulty: existing.difficulty },
      occurredAt: existing.submittedAt,
    });

    return { xpAwarded: awardRes.awarded ? awardRes.amount : 0 };
  }
}
