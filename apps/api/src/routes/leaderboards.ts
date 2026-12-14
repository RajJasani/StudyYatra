import type { PrismaClient } from "@prisma/client";
import {
  LeaderboardExportFormatSchema,
  LeaderboardQuerySchema,
  LeaderboardScopeSchema,
  LeaderboardWindowSchema,
} from "@studyyatra/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../lib/errors.js";
import { requireRole } from "../plugins/authGuard.js";
import type { LeaderboardService } from "../services/leaderboardService.js";
import type { LeagueService } from "../services/leagueService.js";

const PrivacyUpdateBodySchema = z.object({
  isAnonymous: z.boolean().optional(),
  optOutLeaderboard: z.boolean().optional(),
  displayAlias: z.string().trim().min(2).max(80).optional(),
});

const ExportQuerySchema = z.object({
  scope: LeaderboardScopeSchema.default("league"),
  window: LeaderboardWindowSchema.default("weekly"),
  format: LeaderboardExportFormatSchema.default("csv"),
});

export async function registerLeaderboardRoutes(
  app: FastifyInstance,
  params: {
    prisma: PrismaClient;
    leagueService: LeagueService;
    leaderboardService: LeaderboardService;
  },
): Promise<void> {
  const { prisma, leagueService, leaderboardService } = params;
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    "/leaderboards",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { querystring: LeaderboardQuerySchema },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      return leaderboardService.getLeaderboard({
        viewerUserId: request.authUser.id,
        scope: request.query.scope,
        window: request.query.window,
        limit: request.query.limit,
        auditMode: false,
      });
    },
  );

  typedApp.get(
    "/leaderboards/export",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { querystring: ExportQuerySchema },
    },
    async (request, reply) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const exported = await leaderboardService.exportLeaderboard({
        actorUserId: request.authUser.id,
        scope: request.query.scope,
        window: request.query.window,
        format: request.query.format,
        auditMode: false,
      });

      return reply
        .header("Content-Type", exported.contentType)
        .header("Content-Disposition", `attachment; filename="${exported.filename}"`)
        .send(exported.body);
    },
  );

  typedApp.get(
    "/faculty/audit/leaderboards/export",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: { querystring: ExportQuerySchema },
    },
    async (request, reply) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const exported = await leaderboardService.exportLeaderboard({
        actorUserId: request.authUser.id,
        scope: request.query.scope,
        window: request.query.window,
        format: request.query.format,
        auditMode: true,
      });

      return reply
        .header("Content-Type", exported.contentType)
        .header("Content-Disposition", `attachment; filename="audit-${exported.filename}"`)
        .send(exported.body);
    },
  );

  typedApp.put(
    "/leaderboards/privacy",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { body: PrivacyUpdateBodySchema },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }

      const updated = await prisma.user.update({
        where: { id: request.authUser.id },
        data: {
          ...(request.body.isAnonymous !== undefined
            ? { isAnonymous: request.body.isAnonymous }
            : {}),
          ...(request.body.optOutLeaderboard !== undefined
            ? { optOutLeaderboard: request.body.optOutLeaderboard }
            : {}),
          ...(request.body.displayAlias !== undefined
            ? { displayAlias: request.body.displayAlias }
            : {}),
        },
        select: {
          id: true,
          isAnonymous: true,
          optOutLeaderboard: true,
          displayAlias: true,
        },
      });

      if (updated.optOutLeaderboard) {
        await leaderboardService.removeOptedOutStudent(updated.id);
      } else if (request.body.optOutLeaderboard === false) {
        await leagueService.ensureStudentInCurrentLeague(updated.id);
      }

      return { privacy: updated };
    },
  );

  typedApp.post("/admin/leagues/rollover", { preHandler: [requireRole("ADMIN")] }, async () => {
    const summary = await leagueService.runWeeklyLeagueRollover();
    return { summary };
  });
}
