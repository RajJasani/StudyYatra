import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import type { PrismaClient } from "@prisma/client";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type { AppEnv } from "./config/env.js";
import {
  AccountLockedError,
  buildErrorBody,
  mapErrorToResponse,
  RateLimitedError,
} from "./lib/errors.js";
import type { ReadinessProbes } from "./lib/probes.js";
import { registerDefaultDenyAuthGuard } from "./plugins/authGuard.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerProtectedRoutes } from "./routes/protected.js";
import { AuthService } from "./services/authService.js";
import { LoggingMailer, type Mailer } from "./services/mailer.js";
import type { RateLimitStore } from "./services/rateLimiter.js";
import type { SessionStore } from "./services/sessionStore.js";

export interface BuildAppOptions {
  env: AppEnv;
  probes: ReadinessProbes;
  prisma: PrismaClient;
  sessions: SessionStore;
  rateLimiter: RateLimitStore;
  mailer?: Mailer;
  enableLogger?: boolean;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { env, probes, prisma, sessions, rateLimiter, mailer, enableLogger = true } = options;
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

  await app.register(helmet, {
    crossOriginResourcePolicy: { policy: "same-site" },
  });

  const allowedOrigins = env.CORS_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
    allowedHeaders: ["Content-Type", "x-csrf-token", "Authorization"],
  });

  await app.register(cookie);

  const resolvedMailer = mailer ?? new LoggingMailer(enableLogger ? app.log : undefined);
  const authService = new AuthService(prisma, sessions, rateLimiter, resolvedMailer, env);

  registerDefaultDenyAuthGuard(app, { env, sessions, authService });

  app.setNotFoundHandler((request, reply) => {
    return reply
      .status(404)
      .send(
        buildErrorBody("NOT_FOUND", `Route ${request.method} ${request.url} not found`, request.id),
      );
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof RateLimitedError || error instanceof AccountLockedError) {
      void reply.header("Retry-After", String(error.retryAfterSeconds));
    }

    const mapped = mapErrorToResponse(error, request.id, isProduction);
    if (mapped.statusCode >= 500) {
      request.log.error({ err: error, requestId: request.id }, "Unhandled server error");
    } else {
      request.log.warn({ err: error, requestId: request.id }, "Request failed");
    }
    return reply.status(mapped.statusCode).send(mapped.body);
  });

  await registerHealthRoutes(app, probes);
  await registerAuthRoutes(app, { env, authService, sessions });
  await registerProtectedRoutes(app, { env, prisma, authService });

  return app;
}
