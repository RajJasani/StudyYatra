import { describe, expect, it } from "vitest";
import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  LevelCurveSchema,
  ReadinessResponseSchema,
  TICKET_CLASS_ORDER,
  TicketClassSchema,
  XpRuleConfigSchema,
} from "./index.js";

describe("@studyyatra/shared schemas", () => {
  it("validates consistent API error envelopes", () => {
    const parsed = ApiErrorResponseSchema.parse({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid request payload",
        requestId: "req-123",
        details: [{ path: "email", message: "Required" }],
      },
    });
    expect(parsed.error.code).toBe("VALIDATION_ERROR");
  });

  it("validates health and readiness responses", () => {
    const health = HealthResponseSchema.parse({
      status: "ok",
      service: "studyyatra-api",
      timestamp: new Date().toISOString(),
      uptimeSeconds: 12.5,
    });
    expect(health.status).toBe("ok");

    const ready = ReadinessResponseSchema.parse({
      status: "ready",
      service: "studyyatra-api",
      timestamp: new Date().toISOString(),
      checks: {
        postgres: { status: "up", latencyMs: 3 },
        redis: { status: "up", latencyMs: 1 },
      },
    });
    expect(ready.checks.postgres.status).toBe("up");
  });

  it("exposes railway ticket classes in ascending order", () => {
    expect(TICKET_CLASS_ORDER).toEqual(["General", "Sleeper", "3AC", "2AC", "1AC", "Rajdhani"]);
    for (const tier of TICKET_CLASS_ORDER) {
      expect(TicketClassSchema.parse(tier)).toBe(tier);
    }
  });

  it("validates 6-tier level curves and XP rule config schemas", () => {
    const curve = LevelCurveSchema.parse([
      { ticketClass: "General", minKm: 0 },
      { ticketClass: "Sleeper", minKm: 250 },
      { ticketClass: "3AC", minKm: 750 },
      { ticketClass: "2AC", minKm: 1500 },
      { ticketClass: "1AC", minKm: 3000 },
      { ticketClass: "Rajdhani", minKm: 5000 },
    ]);
    expect(curve).toHaveLength(6);

    expect(() =>
      LevelCurveSchema.parse([
        { ticketClass: "General", minKm: 10 },
        { ticketClass: "Sleeper", minKm: 250 },
        { ticketClass: "3AC", minKm: 750 },
        { ticketClass: "2AC", minKm: 1500 },
        { ticketClass: "1AC", minKm: 3000 },
        { ticketClass: "Rajdhani", minKm: 5000 },
      ]),
    ).toThrow();

    const rule = XpRuleConfigSchema.parse({
      key: "ATTEND_CLASS",
      label: "Attend Class",
      amount: 10,
      formula: "FIXED",
      dailyCap: null,
      perSourceUnique: true,
      enabled: true,
    });
    expect(rule.amount).toBe(10);
  });
});
