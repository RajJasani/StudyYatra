import type { PrismaClient, XpRule } from "@prisma/client";
import { DEFAULT_XP_RULES } from "@studyyatra/xp-engine";
import { describe, expect, it } from "vitest";
import { loadLevelCurve } from "../config/levels.js";
import { XpLedgerService } from "./xpLedgerService.js";
import { XpRulesService, type RedisCacheClient } from "./xpRulesService.js";

class InMemoryRedisCache implements RedisCacheClient {
  public readonly store = new Map<string, string>();
  public getCalls = 0;
  public delCalls = 0;

  public async get(key: string): Promise<string | null> {
    this.getCalls += 1;
    return this.store.get(key) ?? null;
  }

  public async set(key: string, value: string): Promise<string> {
    this.store.set(key, value);
    return "OK";
  }

  public async del(key: string): Promise<number> {
    this.delCalls += 1;
    return this.store.delete(key) ? 1 : 0;
  }
}

interface StoredXpEvent {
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
}

function createInMemoryPrisma(): {
  prisma: PrismaClient;
  events: StoredXpEvent[];
  rules: Map<string, XpRule>;
  auditLogs: { action: string; entityId: string; reason: string | null }[];
  getRuleFindManyCalls: () => number;
} {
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

  const events: StoredXpEvent[] = [];
  const auditLogs: { action: string; entityId: string; reason: string | null }[] = [];
  let ruleFindManyCalls = 0;

  const txClient = {
    xpRule: {
      findMany: async () => {
        ruleFindManyCalls += 1;
        return Array.from(rules.values());
      },
      update: async ({
        where,
        data,
      }: {
        where: { key: string };
        data: Partial<XpRule>;
      }): Promise<XpRule> => {
        const existing = rules.get(where.key);
        if (!existing) {
          throw new Error(`Rule ${where.key} not found`);
        }
        const updated: XpRule = {
          ...existing,
          ...data,
          updatedAt: new Date(),
        };
        rules.set(where.key, updated);
        return updated;
      },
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
        if (where.id) {
          return events.find((e) => e.id === where.id) ?? null;
        }
        const k = where.userId_ruleKey_sourceType_sourceId;
        if (!k) return null;
        return (
          events.find(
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
          ruleKey?: string;
          status: "ACTIVE" | "VOIDED";
          createdAt?: { gte: Date; lt: Date };
        };
      }) => {
        return events.filter((e) => {
          if (e.userId !== where.userId || e.status !== where.status) return false;
          if (where.ruleKey && e.ruleKey !== where.ruleKey) return false;
          if (where.createdAt) {
            return e.createdAt >= where.createdAt.gte && e.createdAt < where.createdAt.lt;
          }
          return true;
        }).length;
      },
      aggregate: async ({ where }: { where: { userId: string; status: "ACTIVE" | "VOIDED" } }) => {
        const sum = events
          .filter((e) => e.userId === where.userId && e.status === where.status)
          .reduce((acc, e) => acc + e.amount, 0);
        return { _sum: { amount: sum } };
      },
      create: async ({
        data,
      }: {
        data: {
          userId: string;
          ruleKey: string;
          sourceType: string;
          sourceId: string;
          amount: number;
          status: "ACTIVE" | "VOIDED";
          createdAt?: Date;
        };
      }) => {
        const dup = events.find(
          (e) =>
            e.userId === data.userId &&
            e.ruleKey === data.ruleKey &&
            e.sourceType === data.sourceType &&
            e.sourceId === data.sourceId,
        );
        if (dup) {
          throw new Error("Unique constraint violation");
        }
        const created: StoredXpEvent = {
          id: `evt-${events.length + 1}`,
          userId: data.userId,
          ruleKey: data.ruleKey,
          sourceType: data.sourceType,
          sourceId: data.sourceId,
          amount: data.amount,
          status: data.status,
          voidReason: null,
          voidedById: null,
          voidedAt: null,
          createdAt: data.createdAt ?? new Date(),
        };
        events.push(created);
        return created;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<StoredXpEvent> }) => {
        const idx = events.findIndex((e) => e.id === where.id);
        const target = events[idx];
        if (!target) {
          throw new Error("Event not found");
        }
        const updated: StoredXpEvent = { ...target, ...data };
        events[idx] = updated;
        return updated;
      },
    },
    user: {
      update: async () => ({}),
    },
    auditLog: {
      create: async ({
        data,
      }: {
        data: { action: string; entityId: string; reason?: string | null };
      }) => {
        auditLogs.push({
          action: data.action,
          entityId: data.entityId,
          reason: data.reason ?? null,
        });
        return data;
      },
    },
  };

  const prisma = {
    ...txClient,
    $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> => fn(txClient),
  } as unknown as PrismaClient;

  return {
    prisma,
    events,
    rules,
    auditLogs,
    getRuleFindManyCalls: () => ruleFindManyCalls,
  };
}

describe("XpRulesService & XpLedgerService", () => {
  it("loads ticket class level curve from config and supports env JSON overrides", () => {
    const fileCurve = loadLevelCurve();
    expect(fileCurve).toHaveLength(6);
    expect(fileCurve[0]).toEqual({ ticketClass: "General", minKm: 0 });
    expect(fileCurve[5]).toEqual({ ticketClass: "Rajdhani", minKm: 5000 });

    const overrideCurve = loadLevelCurve(
      JSON.stringify([
        { ticketClass: "General", minKm: 0 },
        { ticketClass: "Sleeper", minKm: 100 },
        { ticketClass: "3AC", minKm: 300 },
        { ticketClass: "2AC", minKm: 600 },
        { ticketClass: "1AC", minKm: 1200 },
        { ticketClass: "Rajdhani", minKm: 2400 },
      ]),
    );
    expect(overrideCurve[5]?.minKm).toBe(2400);
  });

  it("caches rules in Redis and invalidates immediately when admin updates a rule", async () => {
    const { prisma, getRuleFindManyCalls, auditLogs } = createInMemoryPrisma();
    const redis = new InMemoryRedisCache();
    const rulesService = new XpRulesService(prisma, redis);
    const ledgerService = new XpLedgerService(prisma, rulesService, loadLevelCurve());

    // 1st call misses Redis -> queries DB once
    const first = await ledgerService.awardXpForEvent({
      userId: "stu-1",
      ruleKey: "ATTEND_CLASS",
      sourceType: "ATTENDANCE",
      sourceId: "PY101-day1",
      verifiedSource: true,
      payload: { present: true },
    });
    expect(first).toMatchObject({ awarded: true, amount: 10 });
    expect(getRuleFindManyCalls()).toBe(1);

    // 2nd call hits Redis cache -> no DB query
    await ledgerService.awardXpForEvent({
      userId: "stu-1",
      ruleKey: "ATTEND_CLASS",
      sourceType: "ATTENDANCE",
      sourceId: "PY101-day2",
      verifiedSource: true,
      payload: { present: true },
    });
    expect(getRuleFindManyCalls()).toBe(1);

    // Admin updates ATTEND_CLASS from 10 to 25 -> invalidates Redis without deploy
    await rulesService.updateRule(
      "ATTEND_CLASS",
      { amount: 25, reason: "Boosted attendance incentive for Term 2" },
      "admin-1",
    );
    expect(redis.delCalls).toBe(1);
    expect(auditLogs).toHaveLength(1);

    const afterRuleChange = await ledgerService.awardXpForEvent({
      userId: "stu-1",
      ruleKey: "ATTEND_CLASS",
      sourceType: "ATTENDANCE",
      sourceId: "PY101-day3",
      verifiedSource: true,
      payload: { present: true },
    });
    expect(afterRuleChange).toMatchObject({ awarded: true, amount: 25 });
    expect(getRuleFindManyCalls()).toBe(2);
  });

  it("enforces duplicate-award idempotency and excludes voided events from student XP totals", async () => {
    const { prisma, events, auditLogs } = createInMemoryPrisma();
    const redis = new InMemoryRedisCache();
    const rulesService = new XpRulesService(prisma, redis);
    const ledgerService = new XpLedgerService(prisma, rulesService, loadLevelCurve());

    const day = new Date("2026-12-14T10:00:00.000Z");

    const granted = await ledgerService.awardXpForEvent({
      userId: "stu-42",
      ruleKey: "CODING_PROBLEM",
      sourceType: "CODING_SUBMISSION",
      sourceId: "lc-two-sum",
      verifiedSource: true,
      payload: { difficulty: "HARD" },
      occurredAt: day,
    });
    expect(granted).toMatchObject({ awarded: true, amount: 40 });

    // Duplicate real-world event rejected idempotently
    const duplicate = await ledgerService.awardXpForEvent({
      userId: "stu-42",
      ruleKey: "CODING_PROBLEM",
      sourceType: "CODING_SUBMISSION",
      sourceId: "lc-two-sum",
      verifiedSource: true,
      payload: { difficulty: "HARD" },
      occurredAt: day,
    });
    expect(duplicate).toEqual({
      awarded: false,
      amount: 0,
      reason: "DUPLICATE_SOURCE",
    });

    // Second distinct coding problem awards 20 XP -> total 60 XP
    await ledgerService.awardXpForEvent({
      userId: "stu-42",
      ruleKey: "CODING_PROBLEM",
      sourceType: "CODING_SUBMISSION",
      sourceId: "lc-valid-parens",
      verifiedSource: true,
      payload: { difficulty: "MEDIUM" },
      occurredAt: day,
    });

    let summary = await ledgerService.getStudentXpSummary("stu-42");
    expect(summary.totalXp).toBe(60);
    expect(summary.activeEventCount).toBe(2);

    // Faculty voids the first 40 XP event with a logged reason
    const firstEventId = events[0]?.id;
    expect(firstEventId).toBeDefined();
    await ledgerService.voidXpEvent({
      eventId: firstEventId!,
      voidedById: "faculty-1",
      voidReason: "Verified answer-sharing violation",
    });

    summary = await ledgerService.getStudentXpSummary("stu-42");
    expect(summary.totalXp).toBe(20);
    expect(summary.activeEventCount).toBe(1);
    expect(events[0]?.status).toBe("VOIDED");
    expect(auditLogs.some((log) => log.action === "XP_EVENT_VOIDED")).toBe(true);
  });
});
