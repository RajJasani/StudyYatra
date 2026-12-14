import type {
  Difficulty,
  LevelCurveEntry,
  TicketClass,
  XpActionType,
  XpEventStatus,
  XpRuleConfig,
} from "@studyyatra/shared";

export interface XpRuleDefinition {
  readonly key: string;
  readonly amount: number;
  readonly formula: string | null;
  readonly dailyCap: number | null;
  readonly perSourceUnique: boolean;
  readonly enabled: boolean;
}

export interface XpAwardPayload {
  readonly present?: boolean;
  readonly onTime?: boolean;
  readonly correctCount?: number;
  readonly totalQuestions?: number;
  readonly scorePercent?: number;
  readonly difficulty?: Difficulty;
  readonly streakDays?: number;
  readonly lastBonusStreakDays?: number;
  readonly questRewardXp?: number;
  readonly battleBonusXp?: number;
  readonly topicId?: string;
}

export interface XpAwardEventInput {
  readonly userId: string;
  readonly ruleKey: XpActionType | string;
  readonly sourceType: string;
  readonly sourceId: string;
  readonly verifiedSource: boolean;
  readonly payload?: XpAwardPayload;
}

export interface XpAwardContext {
  readonly actionsCompletedToday: number;
  readonly duplicateSourceExists: boolean;
  readonly currentTotalXp?: number;
  readonly levelCurve?: readonly LevelCurveEntry[];
}

export type XpRejectionReason =
  | "RULE_MISMATCH"
  | "RULE_DISABLED"
  | "UNVERIFIED_SOURCE"
  | "DUPLICATE_SOURCE"
  | "DAILY_CAP_REACHED"
  | "ABSENT_NO_XP"
  | "LATE_SUBMISSION_NO_XP"
  | "STREAK_THRESHOLD_NOT_MET"
  | "STREAK_BONUS_ALREADY_CLAIMED"
  | "INVALID_EVENT_PAYLOAD"
  | "NON_POSITIVE_AMOUNT";

export type AwardResult =
  | {
      readonly awarded: true;
      readonly amount: number;
      readonly reason: string;
      readonly ticketClassAfter?: TicketClass;
    }
  | {
      readonly awarded: false;
      readonly amount: 0;
      readonly reason: XpRejectionReason;
    };

export const DEFAULT_XP_RULES: readonly XpRuleConfig[] = [
  {
    key: "ATTEND_CLASS",
    label: "Attend Class (Official Attendance)",
    amount: 10,
    formula: "FIXED",
    dailyCap: null,
    perSourceUnique: true,
    enabled: true,
  },
  {
    key: "SUBMIT_ASSIGNMENT",
    label: "Submit Classwork / Homework On Time",
    amount: 20,
    formula: "FIXED",
    dailyCap: null,
    perSourceUnique: true,
    enabled: true,
  },
  {
    key: "DAILY_QUIZ",
    label: "Daily Quiz (15 + 5 per correct)",
    amount: 15,
    formula: "BASE + 5 * correctCount",
    dailyCap: 1,
    perSourceUnique: true,
    enabled: true,
  },
  {
    key: "BIWEEKLY_TEST",
    label: "Bi-Weekly Test (score% / 2)",
    amount: 0,
    formula: "scorePercent / 2",
    dailyCap: null,
    perSourceUnique: true,
    enabled: true,
  },
  {
    key: "CODING_PROBLEM",
    label: "Verified Coding Problem (10 / 20 / 40)",
    amount: 10,
    formula: "DIFFICULTY:EASY=10,MEDIUM=20,HARD=40",
    dailyCap: 10,
    perSourceUnique: true,
    enabled: true,
  },
  {
    key: "CLUB_DAY",
    label: "Club Day (Verified Participation)",
    amount: 25,
    formula: "FIXED",
    dailyCap: null,
    perSourceUnique: true,
    enabled: true,
  },
  {
    key: "STREAK_BONUS",
    label: "7-Day Streak Bonus (Once Per Streak)",
    amount: 50,
    formula: "STREAK_CYCLE:7",
    dailyCap: null,
    perSourceUnique: true,
    enabled: true,
  },
  {
    key: "HELP_PEER",
    label: "Help a Peer (Max 3/day)",
    amount: 15,
    formula: "FIXED",
    dailyCap: 3,
    perSourceUnique: true,
    enabled: true,
  },
] as const;

function parseQuizFormula(
  formula: string,
  baseAmount: number,
  correctCount: number,
): number | null {
  const baseMatch = /^BASE\s*\+\s*(\d+)\s*\*\s*correctCount$/i.exec(formula.trim());
  if (baseMatch && baseMatch[1] !== undefined) {
    const perCorrect = Number.parseInt(baseMatch[1], 10);
    return baseAmount + perCorrect * correctCount;
  }

  const explicitMatch = /^(\d+)\s*\+\s*(\d+)\s*\*\s*correctCount$/i.exec(formula.trim());
  if (explicitMatch && explicitMatch[1] !== undefined && explicitMatch[2] !== undefined) {
    const explicitBase = Number.parseInt(explicitMatch[1], 10);
    const perCorrect = Number.parseInt(explicitMatch[2], 10);
    return explicitBase + perCorrect * correctCount;
  }

  return null;
}

function parseScoreDivisorFormula(formula: string, scorePercent: number): number | null {
  const match = /^scorePercent\s*\/\s*(\d+(?:\.\d+)?)$/i.exec(formula.trim());
  if (!match || match[1] === undefined) {
    return null;
  }
  const divisor = Number.parseFloat(match[1]);
  if (!Number.isFinite(divisor) || divisor <= 0) {
    return null;
  }
  return Math.round(scorePercent / divisor);
}

function parseDifficultyFormula(formula: string, difficulty: Difficulty): number | null {
  const prefixMatch = /^DIFFICULTY:(.+)$/i.exec(formula.trim());
  if (!prefixMatch || prefixMatch[1] === undefined) {
    return null;
  }

  const parts = prefixMatch[1].split(",");
  for (const part of parts) {
    const [rawKey, rawVal] = part.split("=").map((s) => s.trim());
    if (rawKey === difficulty && rawVal !== undefined) {
      const parsed = Number.parseInt(rawVal, 10);
      if (Number.isInteger(parsed) && parsed >= 0) {
        return parsed;
      }
    }
  }

  return null;
}

function parseStreakCycleDays(formula: string | null): number {
  if (!formula) {
    return 7;
  }
  const match = /^STREAK_CYCLE:(\d+)$/i.exec(formula.trim());
  if (match && match[1] !== undefined) {
    const parsed = Number.parseInt(match[1], 10);
    if (parsed > 0) {
      return parsed;
    }
  }
  return 7;
}

function reject(reason: XpRejectionReason): AwardResult {
  return { awarded: false, amount: 0, reason };
}

/**
 * Pure server-side XP evaluator. Zero I/O.
 * Evaluates a candidate learning event against a DB-stored XpRule and runtime context.
 */
export function award(
  event: XpAwardEventInput,
  rule: XpRuleDefinition,
  context: XpAwardContext,
): AwardResult {
  if (event.ruleKey !== rule.key) {
    return reject("RULE_MISMATCH");
  }

  if (!rule.enabled) {
    return reject("RULE_DISABLED");
  }

  if (!event.verifiedSource) {
    return reject("UNVERIFIED_SOURCE");
  }

  if (rule.perSourceUnique && context.duplicateSourceExists) {
    return reject("DUPLICATE_SOURCE");
  }

  if (rule.dailyCap !== null && context.actionsCompletedToday >= rule.dailyCap) {
    return reject("DAILY_CAP_REACHED");
  }

  const payload = event.payload ?? {};
  const formula = rule.formula?.trim() ?? "FIXED";
  let computedAmount = rule.amount;
  let reason = `Awarded for ${rule.key}`;

  switch (event.ruleKey) {
    case "ATTEND_CLASS": {
      if (payload.present === false) {
        return reject("ABSENT_NO_XP");
      }
      reason = "Official class attendance verified";
      break;
    }

    case "SUBMIT_ASSIGNMENT": {
      if (payload.onTime !== true) {
        return reject("LATE_SUBMISSION_NO_XP");
      }
      reason = "Assignment submitted on time";
      break;
    }

    case "DAILY_QUIZ": {
      const correct = payload.correctCount;
      if (correct === undefined || !Number.isInteger(correct) || correct < 0) {
        return reject("INVALID_EVENT_PAYLOAD");
      }
      if (
        payload.totalQuestions !== undefined &&
        (!Number.isInteger(payload.totalQuestions) ||
          payload.totalQuestions < 1 ||
          correct > payload.totalQuestions)
      ) {
        return reject("INVALID_EVENT_PAYLOAD");
      }

      if (formula === "FIXED" || formula.length === 0) {
        computedAmount = rule.amount;
      } else {
        const evaluated = parseQuizFormula(formula, rule.amount, correct);
        if (evaluated === null) {
          return reject("INVALID_EVENT_PAYLOAD");
        }
        computedAmount = evaluated;
      }
      reason = `Daily quiz completed (${correct} correct)`;
      break;
    }

    case "BIWEEKLY_TEST": {
      const scorePercent = payload.scorePercent;
      if (
        scorePercent === undefined ||
        !Number.isFinite(scorePercent) ||
        scorePercent < 0 ||
        scorePercent > 100
      ) {
        return reject("INVALID_EVENT_PAYLOAD");
      }

      if (formula === "FIXED" || formula.length === 0) {
        computedAmount = rule.amount;
      } else {
        const evaluated = parseScoreDivisorFormula(formula, scorePercent);
        if (evaluated === null) {
          return reject("INVALID_EVENT_PAYLOAD");
        }
        computedAmount = evaluated;
      }
      reason = `Bi-weekly test score ${scorePercent}%`;
      break;
    }

    case "CODING_PROBLEM": {
      const difficulty = payload.difficulty;
      if (!difficulty) {
        return reject("INVALID_EVENT_PAYLOAD");
      }

      if (formula === "FIXED" || formula.length === 0) {
        computedAmount = rule.amount;
      } else {
        const evaluated = parseDifficultyFormula(formula, difficulty);
        if (evaluated === null) {
          return reject("INVALID_EVENT_PAYLOAD");
        }
        computedAmount = evaluated;
      }
      reason = `Verified ${difficulty.toLowerCase()} coding problem`;
      break;
    }

    case "CLUB_DAY": {
      reason = "Verified club day participation";
      break;
    }

    case "STREAK_BONUS": {
      const streakDays = payload.streakDays;
      if (streakDays === undefined || !Number.isInteger(streakDays) || streakDays < 0) {
        return reject("INVALID_EVENT_PAYLOAD");
      }
      const thresholdDays = parseStreakCycleDays(formula);
      if (streakDays < thresholdDays) {
        return reject("STREAK_THRESHOLD_NOT_MET");
      }
      if ((payload.lastBonusStreakDays ?? 0) >= thresholdDays) {
        return reject("STREAK_BONUS_ALREADY_CLAIMED");
      }
      computedAmount = rule.amount;
      reason = `${thresholdDays}-day Train on Time streak bonus`;
      break;
    }

    case "HELP_PEER": {
      reason = "Verified peer help contribution";
      break;
    }

    case "QUEST_REWARD": {
      if (formula === "QUEST_CONFIGURED" && payload.questRewardXp !== undefined) {
        if (!Number.isInteger(payload.questRewardXp) || payload.questRewardXp <= 0) {
          return reject("INVALID_EVENT_PAYLOAD");
        }
        computedAmount = payload.questRewardXp;
      } else {
        computedAmount = rule.amount;
      }
      reason = "Topic quest completed";
      break;
    }

    case "BATTLE_BONUS": {
      if (formula === "BATTLE_CONFIGURED" && payload.battleBonusXp !== undefined) {
        if (!Number.isInteger(payload.battleBonusXp) || payload.battleBonusXp <= 0) {
          return reject("INVALID_EVENT_PAYLOAD");
        }
        computedAmount = payload.battleBonusXp;
      } else {
        computedAmount = rule.amount;
      }
      reason = "Station vs Station team battle participation reward";
      break;
    }

    default: {
      computedAmount = rule.amount;
      break;
    }
  }

  const finalAmount = Math.floor(computedAmount);
  if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
    return reject("NON_POSITIVE_AMOUNT");
  }

  if (context.levelCurve && context.currentTotalXp !== undefined) {
    return {
      awarded: true,
      amount: finalAmount,
      reason,
      ticketClassAfter: getTicketClassForKm(
        context.currentTotalXp + finalAmount,
        context.levelCurve,
      ),
    };
  }

  return {
    awarded: true,
    amount: finalAmount,
    reason,
  };
}

/**
 * Pure canonical XP summation over append-only ledger entries.
 * Excludes VOIDED events.
 */
export function computeActiveXpTotal(
  events: readonly { readonly amount: number; readonly status: XpEventStatus }[],
): number {
  let total = 0;
  for (const event of events) {
    if (event.status === "ACTIVE") {
      total += event.amount;
    }
  }
  return Math.max(0, total);
}

/**
 * Maps total accumulated kilometres (XP) to a StudyYatra railway ticket class
 * using a config-provided level curve (never hardcoded).
 */
export function getTicketClassForKm(
  totalKm: number,
  levelCurve: readonly LevelCurveEntry[],
): TicketClass {
  const safeKm = Math.max(0, totalKm);
  let current: TicketClass = levelCurve[0]?.ticketClass ?? "General";

  for (const tier of levelCurve) {
    if (safeKm >= tier.minKm) {
      current = tier.ticketClass;
    }
  }

  return current;
}
