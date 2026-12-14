import type { PrismaClient } from "@prisma/client";
import { AllowlistAddRequestSchema, OnboardingRequestSchema } from "@studyyatra/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppEnv } from "../config/env.js";
import { NotFoundError, UnauthorizedError } from "../lib/errors.js";
import {
  assertFacultySectionAccess,
  CSRF_COOKIE_NAME,
  requireRole,
  SESSION_COOKIE_NAME,
} from "../plugins/authGuard.js";
import type { AuthService } from "../services/authService.js";

function isHttpsRequest(request: FastifyRequest): boolean {
  const forwarded = request.headers["x-forwarded-proto"];
  if (typeof forwarded === "string") {
    return forwarded.split(",")[0]?.trim() === "https";
  }
  return request.protocol === "https";
}

export async function registerProtectedRoutes(
  app: FastifyInstance,
  params: {
    env: AppEnv;
    prisma: PrismaClient;
    authService: AuthService;
  },
): Promise<void> {
  const { prisma, authService } = params;
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    "/me",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError();
      }
      return { user: request.authUser };
    },
  );

  typedApp.get(
    "/campuses",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async () => {
      const campuses = await prisma.campus.findMany({
        orderBy: { name: "asc" },
        include: {
          sections: {
            orderBy: { code: "asc" },
            select: { id: true, code: true, name: true, cohortYear: true },
          },
        },
      });
      return { campuses };
    },
  );

  typedApp.post(
    "/onboarding",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { body: OnboardingRequestSchema },
    },
    async (request, reply) => {
      if (!request.authUser || !request.authSessionId) {
        throw new UnauthorizedError();
      }

      const { user, session } = await authService.completeOnboarding({
        userId: request.authUser.id,
        role: request.authUser.role,
        sessionId: request.authSessionId,
        campusId: request.body.campusId,
        sectionId: request.body.sectionId,
        displayAlias: request.body.displayAlias,
        isAnonymous: request.body.isAnonymous,
      });

      const secureCookie = isHttpsRequest(request);
      reply.setCookie(SESSION_COOKIE_NAME, session.sessionId, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: secureCookie,
        maxAge: session.ttlSeconds,
      });
      reply.setCookie(CSRF_COOKIE_NAME, session.data.csrfToken, {
        httpOnly: false,
        sameSite: "lax",
        path: "/",
        secure: secureCookie,
        maxAge: session.ttlSeconds,
      });

      return { user };
    },
  );

  typedApp.get(
    "/sections/:sectionId/roster",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: {
        params: z.object({ sectionId: z.string().min(1) }),
      },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError();
      }
      const { sectionId } = request.params;
      assertFacultySectionAccess(request.authUser, sectionId);

      const section = await prisma.section.findUnique({
        where: { id: sectionId },
        include: {
          campus: { select: { id: true, code: true, name: true } },
          users: {
            where: { role: "STUDENT" },
            orderBy: { name: "asc" },
            select: {
              id: true,
              name: true,
              displayAlias: true,
              isAnonymous: true,
              lastActiveAt: true,
            },
          },
        },
      });

      if (!section) {
        throw new NotFoundError(`Section '${sectionId}' not found`);
      }

      return { section };
    },
  );

  typedApp.get("/admin/allowlist", { preHandler: [requireRole("ADMIN")] }, async () => {
    const entries = await authService.listAllowlist();
    return { entries };
  });

  typedApp.post(
    "/admin/allowlist",
    {
      preHandler: [requireRole("ADMIN")],
      schema: { body: AllowlistAddRequestSchema },
    },
    async (request, reply) => {
      if (!request.authUser) {
        throw new UnauthorizedError();
      }
      const entry = await authService.addToAllowlist(
        request.body.email,
        request.authUser.id,
        request.body.note,
      );
      return reply.status(201).send({ entry });
    },
  );

  typedApp.delete(
    "/admin/allowlist/:email",
    {
      preHandler: [requireRole("ADMIN")],
      schema: { params: z.object({ email: z.string().email() }) },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError();
      }
      await authService.removeFromAllowlist(request.params.email, request.authUser.id);
      return { deleted: true };
    },
  );
}
