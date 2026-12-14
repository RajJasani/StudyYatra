import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  ReadinessResponseSchema,
} from "@studyyatra/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "./app.js";
import { EnvValidationError, parseEnv, type AppEnv } from "./config/env.js";
import { ValidationError } from "./lib/errors.js";

const validEnv: AppEnv = {
  NODE_ENV: "test",
  API_PORT: 4000,
  API_HOST: "127.0.0.1",
  LOG_LEVEL: "error",
  DATABASE_URL: "postgresql://studyyatra:secret@localhost:5432/studyyatra",
  REDIS_URL: "redis://localhost:6379",
  CORS_ORIGIN: "http://localhost:3000",
};

describe("env validation", () => {
  it("parses valid environment configuration", () => {
    const parsed = parseEnv({
      NODE_ENV: "development",
      API_PORT: "4000",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/studyyatra",
      REDIS_URL: "redis://localhost:6379",
    });

    expect(parsed.API_PORT).toBe(4000);
    expect(parsed.API_HOST).toBe("0.0.0.0");
  });

  it("fails fast with clear issues when required variables are missing or invalid", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "mysql://bad-scheme",
      }),
    ).toThrowError(EnvValidationError);

    try {
      parseEnv({});
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(EnvValidationError);
      const envErr = err as EnvValidationError;
      expect(envErr.message).toContain("DATABASE_URL");
      expect(envErr.message).toContain("REDIS_URL");
    }
  });
});

describe("health and error handling", () => {
  it("GET /healthz returns 200 ok", async () => {
    const app = await buildApp({
      env: validEnv,
      enableLogger: false,
      probes: {
        checkPostgres: async () => ({ status: "up", latencyMs: 1 }),
        checkRedis: async () => ({ status: "up", latencyMs: 1 }),
      },
    });

    const response = await app.inject({ method: "GET", url: "/healthz" });
    expect(response.statusCode).toBe(200);
    const body = HealthResponseSchema.parse(response.json());
    expect(body.status).toBe("ok");
    expect(body.service).toBe("studyyatra-api");
    await app.close();
  });

  it("GET /readyz returns 200 when Postgres and Redis are up", async () => {
    const app = await buildApp({
      env: validEnv,
      enableLogger: false,
      probes: {
        checkPostgres: async () => ({ status: "up", latencyMs: 2 }),
        checkRedis: async () => ({ status: "up", latencyMs: 1 }),
      },
    });

    const response = await app.inject({ method: "GET", url: "/readyz" });
    expect(response.statusCode).toBe(200);
    const body = ReadinessResponseSchema.parse(response.json());
    expect(body.status).toBe("ready");
    expect(body.checks.postgres.status).toBe("up");
    expect(body.checks.redis.status).toBe("up");
    await app.close();
  });

  it("GET /readyz returns 503 when Postgres or Redis is down", async () => {
    const app = await buildApp({
      env: validEnv,
      enableLogger: false,
      probes: {
        checkPostgres: async () => ({ status: "down", latencyMs: 5, error: "connection refused" }),
        checkRedis: async () => ({ status: "up", latencyMs: 1 }),
      },
    });

    const response = await app.inject({ method: "GET", url: "/readyz" });
    expect(response.statusCode).toBe(503);
    const body = ReadinessResponseSchema.parse(response.json());
    expect(body.status).toBe("not_ready");
    expect(body.checks.postgres.status).toBe("down");
    expect(body.checks.redis.status).toBe("up");
    await app.close();
  });

  it("returns consistent JSON error shape for 404, validation errors, and 500s", async () => {
    const app = await buildApp({
      env: { ...validEnv, NODE_ENV: "production" },
      enableLogger: false,
      probes: {
        checkPostgres: async () => ({ status: "up", latencyMs: 1 }),
        checkRedis: async () => ({ status: "up", latencyMs: 1 }),
      },
    });

    app.get("/test-validation", async () => {
      const schema = z.object({ count: z.number() });
      schema.parse({ count: "not-a-number" });
    });

    app.get("/test-app-error", async () => {
      throw new ValidationError("Bad ticket code", { field: "ticketCode" });
    });

    app.get("/test-crash", async () => {
      throw new Error("Sensitive internal stack detail");
    });

    const notFound = await app.inject({ method: "GET", url: "/does-not-exist" });
    expect(notFound.statusCode).toBe(404);
    expect(ApiErrorResponseSchema.parse(notFound.json()).error.code).toBe("NOT_FOUND");

    const zodErr = await app.inject({ method: "GET", url: "/test-validation" });
    expect(zodErr.statusCode).toBe(400);
    expect(ApiErrorResponseSchema.parse(zodErr.json()).error.code).toBe("VALIDATION_ERROR");

    const appErr = await app.inject({ method: "GET", url: "/test-app-error" });
    expect(appErr.statusCode).toBe(400);
    expect(ApiErrorResponseSchema.parse(appErr.json()).error.message).toBe("Bad ticket code");

    const crash = await app.inject({ method: "GET", url: "/test-crash" });
    expect(crash.statusCode).toBe(500);
    const parsedCrash = ApiErrorResponseSchema.parse(crash.json());
    expect(parsedCrash.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(parsedCrash.error.message).not.toContain("Sensitive internal stack detail");

    await app.close();
  });
});
