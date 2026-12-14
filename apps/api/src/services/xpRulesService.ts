import type { PrismaClient, XpRule } from "@prisma/client";
import type { XpRuleDefinition } from "@studyyatra/xp-engine";

export interface RedisCacheClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: "EX", time: number): Promise<unknown>;
  del(key: string): Promise<number>;
}

export interface XpRuleUpdateInput {
  amount?: number;
  formula?: string | null;
  dailyCap?: number | null;
  perSourceUnique?: boolean;
  enabled?: boolean;
  reason: string;
}

const XP_RULES_CACHE_KEY = "studyyatra:xp-rules:v1";
const CACHE_TTL_SECONDS = 300;

function toRuleDefinition(row: XpRule): XpRuleDefinition {
  return {
    key: row.key,
    amount: row.amount,
    formula: row.formula,
    dailyCap: row.dailyCap,
    perSourceUnique: row.perSourceUnique,
    enabled: row.enabled,
  };
}

export class XpRulesService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly redis: RedisCacheClient,
  ) {}

  public async getAllRules(): Promise<XpRuleDefinition[]> {
    const cached = await this.redis.get(XP_RULES_CACHE_KEY);
    if (cached !== null) {
      const parsed = JSON.parse(cached) as XpRuleDefinition[];
      return parsed;
    }

    const rows = await this.prisma.xpRule.findMany({
      orderBy: { key: "asc" },
    });
    const rules = rows.map(toRuleDefinition);
    await this.redis.set(XP_RULES_CACHE_KEY, JSON.stringify(rules), "EX", CACHE_TTL_SECONDS);
    return rules;
  }

  public async getRule(ruleKey: string): Promise<XpRuleDefinition | null> {
    const rules = await this.getAllRules();
    return rules.find((rule) => rule.key === ruleKey) ?? null;
  }

  public async updateRule(
    ruleKey: string,
    patch: XpRuleUpdateInput,
    updatedById: string,
  ): Promise<XpRuleDefinition> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const rule = await tx.xpRule.update({
        where: { key: ruleKey },
        data: {
          ...(patch.amount !== undefined ? { amount: patch.amount } : {}),
          ...(patch.formula !== undefined ? { formula: patch.formula } : {}),
          ...(patch.dailyCap !== undefined ? { dailyCap: patch.dailyCap } : {}),
          ...(patch.perSourceUnique !== undefined
            ? { perSourceUnique: patch.perSourceUnique }
            : {}),
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          updatedById,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: updatedById,
          action: "XP_RULE_UPDATED",
          entityType: "XpRule",
          entityId: ruleKey,
          reason: patch.reason,
          metadata: {
            amount: rule.amount,
            formula: rule.formula,
            dailyCap: rule.dailyCap,
            perSourceUnique: rule.perSourceUnique,
            enabled: rule.enabled,
          },
        },
      });

      return rule;
    });

    await this.invalidateCache();
    return toRuleDefinition(updated);
  }

  public async invalidateCache(): Promise<void> {
    await this.redis.del(XP_RULES_CACHE_KEY);
  }
}
