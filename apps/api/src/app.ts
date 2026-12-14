import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type { AppEnv } from "./config/env.js";
import { buildErrorBody, mapErrorToResponse } from "./lib/errors.js";
import type { ReadinessProbes } from "./lib/probes.js";
import { registerHealthRoutes } from "./routes/health.js";

export interface BuildAppOptions {
  env: AppEnv;
  probes: ReadinessProbes;
  enableLogger?: boolean;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { env, probes, enableLogger = true } = options;
  const isProduction = env.NODE_ENV === "production";

  const app = Fastify({
    logger: enableLogger
      ? {
          level: env.LOG_LEVEL,
          redact: ["req.headers.authorization", "req.headers.cookie"],
        }
      : false,
    trustProxy: true,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet);

  const allowedOrigins = env.CORS_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
  });

  app.setNotFoundHandler((request, reply) => {
    return reply
      .status(404)
      .send(
        buildErrorBody("NOT_FOUND", `Route ${request.method} ${request.url} not found`, request.id),
      );
  });

  app.setErrorHandler((error, request, reply) => {
    const mapped = mapErrorToResponse(error, request.id, isProduction);
    if (mapped.statusCode >= 500) {
      request.log.error({ err: error, requestId: request.id }, "Unhandled server error");
    } else {
      request.log.warn({ err: error, requestId: request.id }, "Request failed");
    }
    return reply.status(mapped.statusCode).send(mapped.body);
  });

  await registerHealthRoutes(app, probes);

  return app;
}
