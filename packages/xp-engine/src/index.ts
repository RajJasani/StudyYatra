import type { TicketClass, XpActionType } from "@studyyatra/shared";

export interface XpRuleDefinition {
  readonly actionType: XpActionType;
  readonly baseXp: number;
  readonly dailyCapCount: number | null;
  readonly enabled: boolean;
}

export interface XpEvaluationInput {
  readonly rule: XpRuleDefinition;
  readonly bonusXp?: number;
  readonly actionsCompletedToday: number;
  readonly verifiedSource: boolean;
}

export interface XpEvaluationResult {
  readonly granted: boolean;
  readonly xpDelta: number;
  readonly reason:
    "GRANTED" | "RULE_DISABLED" | "UNVERIFIED_SOURCE" | "DAILY_CAP_REACHED" | "NON_POSITIVE_XP";
}

export interface TicketClassThreshold {
  readonly ticketClass: TicketClass;
  readonly minKm: number;
}

export const DEFAULT_TICKET_CLASS_THRESHOLDS: readonly TicketClassThreshold[] = [
  { ticketClass: "General", minKm: 0 },
  { ticketClass: "Sleeper", minKm: 250 },
  { ticketClass: "3AC", minKm: 750 },
  { ticketClass: "2AC", minKm: 1500 },
  { ticketClass: "1AC", minKm: 3000 },
  { ticketClass: "Rajdhani", minKm: 5000 },
] as const;

/**
 * Pure server-side rule evaluator. Performs zero I/O and enforces
 * StudyYatra invariants: verified source required, daily caps respected,
 * and no negative XP grants.
 */
export function evaluateXpGrant(input: XpEvaluationInput): XpEvaluationResult {
  if (!input.rule.enabled) {
    return { granted: false, xpDelta: 0, reason: "RULE_DISABLED" };
  }

  if (!input.verifiedSource) {
    return { granted: false, xpDelta: 0, reason: "UNVERIFIED_SOURCE" };
  }

  if (
    input.rule.dailyCapCount !== null &&
    input.actionsCompletedToday >= input.rule.dailyCapCount
  ) {
    return { granted: false, xpDelta: 0, reason: "DAILY_CAP_REACHED" };
  }

  const rawXp = input.rule.baseXp + (input.bonusXp ?? 0);
  if (rawXp <= 0) {
    return { granted: false, xpDelta: 0, reason: "NON_POSITIVE_XP" };
  }

  return {
    granted: true,
    xpDelta: Math.floor(rawXp),
    reason: "GRANTED",
  };
}

/**
 * Maps total accumulated kilometres (XP) to a StudyYatra railway ticket class.
 */
export function getTicketClassForKm(
  totalKm: number,
  thresholds: readonly TicketClassThreshold[] = DEFAULT_TICKET_CLASS_THRESHOLDS,
): TicketClass {
  const safeKm = Math.max(0, totalKm);
  let current: TicketClass = "General";

  for (const tier of thresholds) {
    if (safeKm >= tier.minKm) {
      current = tier.ticketClass;
    }
  }

  return current;
}
