import { describe, expect, it } from "vitest";
import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  ReadinessResponseSchema,
  TICKET_CLASS_ORDER,
  TicketClassSchema,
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
});
