import type { LevelCurveEntry } from "@studyyatra/shared";
import { describe, expect, it } from "vitest";
import {
  award,
  computeActiveXpTotal,
  DEFAULT_XP_RULES,
  getTicketClassForKm,
  type XpRuleDefinition,
} from "./index.js";

function getRule(key: string): XpRuleDefinition {
  const found = DEFAULT_XP_RULES.find((r) => r.key === key);
  if (!found) {
    throw new Error(`Missing default rule ${key}`);
  }
  return found;
}

const TEST_LEVEL_CURVE: readonly LevelCurveEntry[] = [
  { ticketClass: "General", minKm: 0 },
  { ticketClass: "Sleeper", minKm: 250 },
  { ticketClass: "3AC", minKm: 750 },
  { ticketClass: "2AC", minKm: 1500 },
  { ticketClass: "1AC", minKm: 3000 },
  { ticketClass: "Rajdhani", minKm: 5000 },
];

describe("@studyyatra/xp-engine all 8 default rules & invariants", () => {
  it("ATTEND_CLASS awards 10 XP for official attendance and never deducts XP for absence", () => {
    const rule = getRule("ATTEND_CLASS");

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "ATTEND_CLASS",
          sourceType: "ATTENDANCE",
          sourceId: "PY101-2026-12-01",
          verifiedSource: true,
          payload: { present: true },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: true,
      amount: 10,
      reason: "Official class attendance verified",
    });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "ATTEND_CLASS",
          sourceType: "ATTENDANCE",
          sourceId: "PY101-2026-12-02",
          verifiedSource: true,
          payload: { present: false },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "ABSENT_NO_XP",
    });
  });

  it("SUBMIT_ASSIGNMENT awards 20 XP only when submitted on time", () => {
    const rule = getRule("SUBMIT_ASSIGNMENT");

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "SUBMIT_ASSIGNMENT",
          sourceType: "SUBMISSION",
          sourceId: "asg-1",
          verifiedSource: true,
          payload: { onTime: true },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toMatchObject({ awarded: true, amount: 20 });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "SUBMIT_ASSIGNMENT",
          sourceType: "SUBMISSION",
          sourceId: "asg-2",
          verifiedSource: true,
          payload: { onTime: false },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "LATE_SUBMISSION_NO_XP",
    });
  });

  it("DAILY_QUIZ awards 15 + 5 per correct once per day", () => {
    const rule = getRule("DAILY_QUIZ");

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "DAILY_QUIZ",
          sourceType: "QUIZ_ATTEMPT",
          sourceId: "2026-12-14",
          verifiedSource: true,
          payload: { correctCount: 4, totalQuestions: 5 },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toMatchObject({ awarded: true, amount: 35 });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "DAILY_QUIZ",
          sourceType: "QUIZ_ATTEMPT",
          sourceId: "2026-12-14-second",
          verifiedSource: true,
          payload: { correctCount: 5, totalQuestions: 5 },
        },
        rule,
        { actionsCompletedToday: 1, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "DAILY_CAP_REACHED",
    });
  });

  it("BIWEEKLY_TEST awards score% / 2", () => {
    const rule = getRule("BIWEEKLY_TEST");

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "BIWEEKLY_TEST",
          sourceType: "TEST_RESULT",
          sourceId: "PY101-T1",
          verifiedSource: true,
          payload: { scorePercent: 86 },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toMatchObject({ awarded: true, amount: 43 });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "BIWEEKLY_TEST",
          sourceType: "TEST_RESULT",
          sourceId: "PY101-T2",
          verifiedSource: true,
          payload: { scorePercent: 0 },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "NON_POSITIVE_AMOUNT",
    });
  });

  it("CODING_PROBLEM awards 10/20/40 by difficulty and enforces 10/day cap", () => {
    const rule = getRule("CODING_PROBLEM");

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "CODING_PROBLEM",
          sourceType: "CODING_SUBMISSION",
          sourceId: "lc-1",
          verifiedSource: true,
          payload: { difficulty: "EASY" },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toMatchObject({ awarded: true, amount: 10 });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "CODING_PROBLEM",
          sourceType: "CODING_SUBMISSION",
          sourceId: "lc-2",
          verifiedSource: true,
          payload: { difficulty: "MEDIUM" },
        },
        rule,
        { actionsCompletedToday: 1, duplicateSourceExists: false },
      ),
    ).toMatchObject({ awarded: true, amount: 20 });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "CODING_PROBLEM",
          sourceType: "CODING_SUBMISSION",
          sourceId: "lc-10",
          verifiedSource: true,
          payload: { difficulty: "HARD" },
        },
        rule,
        { actionsCompletedToday: 9, duplicateSourceExists: false },
      ),
    ).toMatchObject({ awarded: true, amount: 40 });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "CODING_PROBLEM",
          sourceType: "CODING_SUBMISSION",
          sourceId: "lc-11",
          verifiedSource: true,
          payload: { difficulty: "HARD" },
        },
        rule,
        { actionsCompletedToday: 10, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "DAILY_CAP_REACHED",
    });
  });

  it("CLUB_DAY awards 25 XP only when verified", () => {
    const rule = getRule("CLUB_DAY");

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "CLUB_DAY",
          sourceType: "CLUB_ACTIVITY",
          sourceId: "club-2026-12-10",
          verifiedSource: true,
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toMatchObject({ awarded: true, amount: 25 });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "CLUB_DAY",
          sourceType: "CLUB_ACTIVITY",
          sourceId: "club-2026-12-11",
          verifiedSource: false,
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "UNVERIFIED_SOURCE",
    });
  });

  it("STREAK_BONUS awards 50 XP once per 7-day streak", () => {
    const rule = getRule("STREAK_BONUS");

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "STREAK_BONUS",
          sourceType: "STREAK",
          sourceId: "streak-cycle-1",
          verifiedSource: true,
          payload: { streakDays: 6, lastBonusStreakDays: 0 },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "STREAK_THRESHOLD_NOT_MET",
    });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "STREAK_BONUS",
          sourceType: "STREAK",
          sourceId: "streak-cycle-1",
          verifiedSource: true,
          payload: { streakDays: 7, lastBonusStreakDays: 0 },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toMatchObject({ awarded: true, amount: 50 });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "STREAK_BONUS",
          sourceType: "STREAK",
          sourceId: "streak-cycle-1-day14",
          verifiedSource: true,
          payload: { streakDays: 14, lastBonusStreakDays: 7 },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "STREAK_BONUS_ALREADY_CLAIMED",
    });
  });

  it("HELP_PEER awards 15 XP and enforces 3/day cap", () => {
    const rule = getRule("HELP_PEER");

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "HELP_PEER",
          sourceType: "PEER_HELP",
          sourceId: "help-3",
          verifiedSource: true,
        },
        rule,
        { actionsCompletedToday: 2, duplicateSourceExists: false },
      ),
    ).toMatchObject({ awarded: true, amount: 15 });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "HELP_PEER",
          sourceType: "PEER_HELP",
          sourceId: "help-4",
          verifiedSource: true,
        },
        rule,
        { actionsCompletedToday: 3, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "DAILY_CAP_REACHED",
    });
  });

  it("rejects duplicate source awards and disabled rules", () => {
    const rule = getRule("ATTEND_CLASS");

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "ATTEND_CLASS",
          sourceType: "ATTENDANCE",
          sourceId: "PY101-2026-12-01",
          verifiedSource: true,
          payload: { present: true },
        },
        rule,
        { actionsCompletedToday: 0, duplicateSourceExists: true },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "DUPLICATE_SOURCE",
    });

    expect(
      award(
        {
          userId: "stu-1",
          ruleKey: "ATTEND_CLASS",
          sourceType: "ATTENDANCE",
          sourceId: "PY101-2026-12-03",
          verifiedSource: true,
          payload: { present: true },
        },
        { ...rule, enabled: false },
        { actionsCompletedToday: 0, duplicateSourceExists: false },
      ),
    ).toEqual({
      awarded: false,
      amount: 0,
      reason: "RULE_DISABLED",
    });
  });

  it("reflects admin-edited rule amounts and formulas immediately without code changes", () => {
    const editedQuizRule: XpRuleDefinition = {
      ...getRule("DAILY_QUIZ"),
      amount: 25,
      formula: "BASE + 10 * correctCount",
    };

    const result = award(
      {
        userId: "stu-1",
        ruleKey: "DAILY_QUIZ",
        sourceType: "QUIZ_ATTEMPT",
        sourceId: "2026-12-15",
        verifiedSource: true,
        payload: { correctCount: 3, totalQuestions: 5 },
      },
      editedQuizRule,
      {
        actionsCompletedToday: 0,
        duplicateSourceExists: false,
        currentTotalXp: 200,
        levelCurve: TEST_LEVEL_CURVE,
      },
    );

    expect(result).toEqual({
      awarded: true,
      amount: 55,
      reason: "Daily quiz completed (3 correct)",
      ticketClassAfter: "Sleeper",
    });
  });

  it("excludes VOIDED events from canonical XP totals and uses configurable level curves", () => {
    const total = computeActiveXpTotal([
      { amount: 20, status: "ACTIVE" },
      { amount: 40, status: "VOIDED" },
      { amount: 15, status: "ACTIVE" },
    ]);
    expect(total).toBe(35);

    const customCurve: readonly LevelCurveEntry[] = [
      { ticketClass: "General", minKm: 0 },
      { ticketClass: "Sleeper", minKm: 100 },
      { ticketClass: "3AC", minKm: 300 },
      { ticketClass: "2AC", minKm: 600 },
      { ticketClass: "1AC", minKm: 1000 },
      { ticketClass: "Rajdhani", minKm: 2000 },
    ];

    expect(getTicketClassForKm(0, customCurve)).toBe("General");
    expect(getTicketClassForKm(100, customCurve)).toBe("Sleeper");
    expect(getTicketClassForKm(350, customCurve)).toBe("3AC");
    expect(getTicketClassForKm(2500, customCurve)).toBe("Rajdhani");
  });
});
