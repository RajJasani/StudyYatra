import { Prisma, type PrismaClient } from "@prisma/client";
import type { LevelCurve, TicketClass } from "@studyyatra/shared";
import {
  award,
  getTicketClassForKm,
  type AwardResult,
  type XpAwardPayload,
} from "@studyyatra/xp-engine";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import type { XpRulesService } from "./xpRulesService.js";

export interface AwardXpRequest {
  userId: string;
  ruleKey: string;
  sourceType: string;
  sourceId: string;
  verifiedSource: boolean;
  payload?: XpAwardPayload;
  occurredAt?: Date;
}

export interface XpAwardedHookEvent {
  userId: string;
  ruleKey: string;
  sourceType: string;
  sourceId: string;
  amount: number;
  occurredAt: Date;
  payload?: XpAwardPayload;
}

export type OnXpAwardedHook = (event: XpAwardedHookEvent) => Promise<void>;

export interface StudentXpSummary {
  userId: string;
  totalXp: number;
  ticketClass: TicketClass;
  activeEventCount: number;
}

function getUtcDayBounds(referenceDate: Date): { start: Date; end: Date } {
  const start = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate(),
      0,
      0,
      0,
      0,
    ),
  );
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export class XpLedgerService {
  private postAwardHook?: OnXpAwardedHook;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly rulesService: XpRulesService,
    private readonly levelCurve: LevelCurve,
  ) {}

  public setOnXpAwarded(hook: OnXpAwardedHook): void {
    this.postAwardHook = hook;
  }

  public async awardXpForEvent(input: AwardXpRequest): Promise<AwardResult> {
    const rule = await this.rulesService.getRule(input.ruleKey);
    if (!rule) {
      throw new NotFoundError(`XP rule '${input.ruleKey}' not found`);
    }

    const referenceDate = input.occurredAt ?? new Date();
    const { start, end } = getUtcDayBounds(referenceDate);

    const [existingDuplicate, actionsCompletedToday, currentTotalXp] = await Promise.all([
      this.prisma.xpEvent.findUnique({
        where: {
          userId_ruleKey_sourceType_sourceId: {
            userId: input.userId,
            ruleKey: input.ruleKey,
            sourceType: input.sourceType,
            sourceId: input.sourceId,
          },
        },
        select: { id: true },
      }),
      this.prisma.xpEvent.count({
        where: {
          userId: input.userId,
          ruleKey: input.ruleKey,
          status: "ACTIVE",
          createdAt: {
            gte: start,
            lt: end,
          },
        },
      }),
      this.getActiveXpTotal(input.userId),
    ]);

    const result = award(
      {
        userId: input.userId,
        ruleKey: input.ruleKey,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        verifiedSource: input.verifiedSource,
        ...(input.payload !== undefined ? { payload: input.payload } : {}),
      },
      rule,
      {
        actionsCompletedToday,
        duplicateSourceExists: existingDuplicate !== null,
        currentTotalXp,
        levelCurve: this.levelCurve,
      },
    );

    if (!result.awarded) {
      return result;
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.xpEvent.create({
          data: {
            userId: input.userId,
            ruleKey: input.ruleKey,
            sourceType: input.sourceType,
            sourceId: input.sourceId,
            amount: result.amount,
            status: "ACTIVE",
            ...(input.occurredAt !== undefined ? { createdAt: input.occurredAt } : {}),
            ...(input.payload !== undefined
              ? { metadata: input.payload as Prisma.InputJsonValue }
              : {}),
          },
        });

        await tx.user.update({
          where: { id: input.userId },
          data: { lastActiveAt: referenceDate },
        });
      });
    } catch (error: unknown) {
      if (isUniqueConstraintError(error)) {
        return {
          awarded: false,
          amount: 0,
          reason: "DUPLICATE_SOURCE",
        };
      }
      throw error;
    }

    if (this.postAwardHook) {
      await this.postAwardHook({
        userId: input.userId,
        ruleKey: input.ruleKey,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        amount: result.amount,
        occurredAt: referenceDate,
        ...(input.payload !== undefined ? { payload: input.payload } : {}),
      });
    }

    return result;
  }

  public async voidXpEvent(params: {
    eventId: string;
    voidedById: string;
    voidReason: string;
  }): Promise<void> {
    if (params.voidReason.trim().length < 3) {
      throw new ValidationError("Void reason must be at least 3 characters");
    }

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.xpEvent.findUnique({
        where: { id: params.eventId },
        select: { id: true, status: true, userId: true, amount: true },
      });

      if (!existing) {
        throw new NotFoundError(`XP event '${params.eventId}' not found`);
      }

      if (existing.status === "VOIDED") {
        throw new ValidationError(`XP event '${params.eventId}' is already voided`);
      }

      await tx.xpEvent.update({
        where: { id: params.eventId },
        data: {
          status: "VOIDED",
          voidReason: params.voidReason.trim(),
          voidedById: params.voidedById,
          voidedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: params.voidedById,
          action: "XP_EVENT_VOIDED",
          entityType: "XpEvent",
          entityId: params.eventId,
          reason: params.voidReason.trim(),
          metadata: {
            studentId: existing.userId,
            voidedAmount: existing.amount,
          },
        },
      });
    });
  }

  public async getActiveXpTotal(userId: string): Promise<number> {
    const aggregate = await this.prisma.xpEvent.aggregate({
      where: {
        userId,
        status: "ACTIVE",
      },
      _sum: {
        amount: true,
      },
    });
    return aggregate._sum.amount ?? 0;
  }

  public async getStudentXpSummary(userId: string): Promise<StudentXpSummary> {
    const [aggregate, activeEventCount] = await Promise.all([
      this.prisma.xpEvent.aggregate({
        where: {
          userId,
          status: "ACTIVE",
        },
        _sum: {
          amount: true,
        },
      }),
      this.prisma.xpEvent.count({
        where: {
          userId,
          status: "ACTIVE",
        },
      }),
    ]);

    const totalXp = aggregate._sum.amount ?? 0;
    return {
      userId,
      totalXp,
      ticketClass: getTicketClassForKm(totalXp, this.levelCurve),
      activeEventCount,
    };
  }
}
