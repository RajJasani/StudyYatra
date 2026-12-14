import { describe, expect, it } from "vitest";
import { evaluateXpGrant, getTicketClassForKm, type XpRuleDefinition } from "./index.js";

const helpPeerRule: XpRuleDefinition = {
  actionType: "HELP_PEER",
  baseXp: 15,
  dailyCapCount: 3,
  enabled: true,
};

describe("@studyyatra/xp-engine", () => {
  it("grants XP when rule is enabled, verified, and under daily cap", () => {
    expect(
      evaluateXpGrant({
        rule: helpPeerRule,
        actionsCompletedToday: 2,
        verifiedSource: true,
      }),
    ).toEqual({
      granted: true,
      xpDelta: 15,
      reason: "GRANTED",
    });
  });

  it("rejects unverified sources and daily cap exhaustion", () => {
    expect(
      evaluateXpGrant({
        rule: helpPeerRule,
        actionsCompletedToday: 0,
        verifiedSource: false,
      }),
    ).toEqual({
      granted: false,
      xpDelta: 0,
      reason: "UNVERIFIED_SOURCE",
    });

    expect(
      evaluateXpGrant({
        rule: helpPeerRule,
        actionsCompletedToday: 3,
        verifiedSource: true,
      }),
    ).toEqual({
      granted: false,
      xpDelta: 0,
      reason: "DAILY_CAP_REACHED",
    });
  });

  it("never produces negative XP", () => {
    expect(
      evaluateXpGrant({
        rule: { ...helpPeerRule, baseXp: -10 },
        actionsCompletedToday: 0,
        verifiedSource: true,
      }),
    ).toEqual({
      granted: false,
      xpDelta: 0,
      reason: "NON_POSITIVE_XP",
    });
  });

  it("maps accumulated km to railway ticket classes", () => {
    expect(getTicketClassForKm(-50)).toBe("General");
    expect(getTicketClassForKm(0)).toBe("General");
    expect(getTicketClassForKm(250)).toBe("Sleeper");
    expect(getTicketClassForKm(750)).toBe("3AC");
    expect(getTicketClassForKm(1500)).toBe("2AC");
    expect(getTicketClassForKm(3000)).toBe("1AC");
    expect(getTicketClassForKm(5000)).toBe("Rajdhani");
  });
});
