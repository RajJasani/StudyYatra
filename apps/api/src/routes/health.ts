import { HealthResponseSchema, ReadinessResponseSchema } from "@studyyatra/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { ReadinessProbes } from "../lib/probes.js";

const SERVICE_NAME = "studyyatra-api";

export async function registerHealthRoutes(
  app: FastifyInstance,
  probes: ReadinessProbes,
): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    "/healthz",
    {
      schema: {
        response: {
          200: HealthResponseSchema,
        },
      },
    },
    async () => {
      return {
        status: "ok" as const,
        service: SERVICE_NAME,
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.round(process.uptime() * 100) / 100,
      };
    },
  );

  typedApp.get(
    "/readyz",
    {
      schema: {
        response: {
          200: ReadinessResponseSchema,
          503: ReadinessResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      const [postgres, redis] = await Promise.all([probes.checkPostgres(), probes.checkRedis()]);
      const allUp = postgres.status === "up" && redis.status === "up";
      const statusCode = allUp ? 200 : 503;

      return reply.status(statusCode).send({
        status: allUp ? "ready" : "not_ready",
        service: SERVICE_NAME,
        timestamp: new Date().toISOString(),
        checks: {
          postgres,
          redis,
        },
      });
    },
  );
}
