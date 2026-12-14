import type { PrismaClient } from "@prisma/client";
import { CreateBattleRequestSchema, SubmitBattleActionSchema } from "@studyyatra/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { NotFoundError, UnauthorizedError } from "../lib/errors.js";
import { requireRole } from "../plugins/authGuard.js";
import type { BattleService } from "../services/battleService.js";
import type { XpRulesService } from "../services/xpRulesService.js";

export async function registerBattleRoutes(
  app: FastifyInstance,
  params: {
    prisma: PrismaClient;
    battleService: BattleService;
    rulesService: XpRulesService;
  },
): Promise<void> {
  const { prisma, battleService, rulesService } = params;
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    "/battles",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const battles = await battleService.listBattles(request.authUser.id);
      return { battles };
    },
  );

  typedApp.get(
    "/battles/:id",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const battle = await battleService.getBattleScoreboard(
        request.params.id,
        request.authUser.id,
      );
      if (!battle) {
        throw new NotFoundError(`Battle '${request.params.id}' not found.`);
      }
      return { battle };
    },
  );

  typedApp.post(
    "/battles/:id/submit",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: SubmitBattleActionSchema,
      },
    },
    async (request, reply) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const result = await battleService.submitToBattle({
        battleId: request.params.id,
        userId: request.authUser.id,
        input: request.body,
      });

      return reply.status(result.duplicate ? 200 : 202).send(result);
    },
  );

  typedApp.get(
    "/faculty/battles/metadata",
    { preHandler: [requireRole("FACULTY", "ADMIN")] },
    async () => {
      const [campuses, sections, rules] = await Promise.all([
        prisma.campus.findMany({ orderBy: { code: "asc" } }),
        prisma.section.findMany({
          orderBy: { code: "asc" },
          include: { campus: { select: { code: true } } },
        }),
        rulesService.getAllRules(),
      ]);
      return {
        campuses,
        sections: sections.map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          campusCode: s.campus.code,
        })),
        rules: rules.filter((r) =>
          ["CODING_PROBLEM", "DAILY_QUIZ", "SUBMIT_ASSIGNMENT", "CLUB_DAY"].includes(r.key),
        ),
      };
    },
  );

  typedApp.post(
    "/faculty/battles",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: { body: CreateBattleRequestSchema },
    },
    async (request, reply) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const battle = await battleService.createBattle(request.authUser.id, request.body);
      return reply.status(201).send({ battle });
    },
  );

  typedApp.post(
    "/faculty/battles/:id/close",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (request) => {
      const closed = await battleService.finalizeBattle(request.params.id);
      const battle = await battleService.getBattleScoreboard(
        request.params.id,
        request.authUser?.id ?? null,
      );
      return { closed, battle };
    },
  );
}
