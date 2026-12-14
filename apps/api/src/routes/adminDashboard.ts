import {
  AdminPreviewXpRuleSchema,
  AdminUpdateQuestSchema,
  AdminUpdateUserSchema,
  AdminUpdateXpRuleSchema,
  UserRoleSchema,
} from "@studyyatra/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../lib/errors.js";
import { requireRole } from "../plugins/authGuard.js";
import type { AdminControlService } from "../services/adminControlService.js";
import type { DashboardAggregationService } from "../services/dashboardAggregationService.js";

export async function registerAdminDashboardRoutes(
  app: FastifyInstance,
  params: {
    adminControl: AdminControlService;
    dashboardAggregation: DashboardAggregationService;
  },
): Promise<void> {
  const { adminControl, dashboardAggregation } = params;
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  // --- Live XP Rules Editor, Effect Preview & Audit History ---
  typedApp.get("/admin/xp-rules", { preHandler: [requireRole("ADMIN")] }, async () => {
    return adminControl.getXpRulesWithHistory();
  });

  typedApp.post(
    "/admin/xp-rules/:key/preview",
    {
      preHandler: [requireRole("ADMIN")],
      schema: {
        params: z.object({ key: z.string().min(1) }),
        body: AdminPreviewXpRuleSchema,
      },
    },
    async (request) => {
      return adminControl.previewXpRuleChange(request.params.key, request.body);
    },
  );

  typedApp.put(
    "/admin/xp-rules/:key",
    {
      preHandler: [requireRole("ADMIN")],
      schema: {
        params: z.object({ key: z.string().min(1) }),
        body: AdminUpdateXpRuleSchema,
      },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const rule = await adminControl.updateXpRule(
        request.params.key,
        request.body,
        request.authUser.id,
      );
      return { rule };
    },
  );

  // --- Badges & Quests Manager ---
  typedApp.get("/admin/badges-quests", { preHandler: [requireRole("ADMIN")] }, async () => {
    return adminControl.listBadgesAndQuests();
  });

  typedApp.patch(
    "/admin/quests/:id",
    {
      preHandler: [requireRole("ADMIN")],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: AdminUpdateQuestSchema,
      },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const quest = await adminControl.updateQuest(
        request.params.id,
        {
          ...(request.body.title !== undefined ? { title: request.body.title } : {}),
          ...(request.body.description !== undefined
            ? { description: request.body.description }
            : {}),
          ...(request.body.targetCount !== undefined
            ? { targetCount: request.body.targetCount }
            : {}),
          ...(request.body.rewardXp !== undefined ? { rewardXp: request.body.rewardXp } : {}),
          ...(request.body.active !== undefined ? { active: request.body.active } : {}),
          reason: request.body.reason,
        },
        request.authUser.id,
      );
      return { quest };
    },
  );

  // --- Leagues & Battles Manager ---
  typedApp.get("/admin/leagues-battles", { preHandler: [requireRole("ADMIN")] }, async () => {
    return adminControl.listLeaguesAndBattles();
  });

  // --- User & Role Manager ---
  typedApp.get(
    "/admin/users",
    {
      preHandler: [requireRole("ADMIN")],
      schema: {
        querystring: z.object({
          search: z.string().max(100).optional(),
          role: UserRoleSchema.optional(),
          limit: z.coerce.number().int().min(1).max(150).optional(),
        }),
      },
    },
    async (request) => {
      return adminControl.listUsers({
        ...(request.query.search !== undefined ? { search: request.query.search } : {}),
        ...(request.query.role !== undefined ? { role: request.query.role } : {}),
        ...(request.query.limit !== undefined ? { limit: request.query.limit } : {}),
      });
    },
  );

  typedApp.patch(
    "/admin/users/:id",
    {
      preHandler: [requireRole("ADMIN")],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: AdminUpdateUserSchema,
      },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const user = await adminControl.updateUser(
        request.params.id,
        {
          ...(request.body.role !== undefined ? { role: request.body.role } : {}),
          ...(request.body.campusId !== undefined ? { campusId: request.body.campusId } : {}),
          ...(request.body.sectionId !== undefined ? { sectionId: request.body.sectionId } : {}),
          ...(request.body.assignedSectionIds !== undefined
            ? { assignedSectionIds: request.body.assignedSectionIds }
            : {}),
          ...(request.body.optOutLeaderboard !== undefined
            ? { optOutLeaderboard: request.body.optOutLeaderboard }
            : {}),
          ...(request.body.unlockAccount !== undefined
            ? { unlockAccount: request.body.unlockAccount }
            : {}),
          ...(request.body.verifyEmail !== undefined
            ? { verifyEmail: request.body.verifyEmail }
            : {}),
          reason: request.body.reason,
        },
        request.authUser.id,
      );
      return { user };
    },
  );

  // --- Audit Log Viewer ---
  typedApp.get(
    "/admin/audit-logs",
    {
      preHandler: [requireRole("ADMIN")],
      schema: {
        querystring: z.object({
          action: z.string().max(80).optional(),
          entityType: z.string().max(64).optional(),
          search: z.string().max(100).optional(),
          limit: z.coerce.number().int().min(1).max(200).optional(),
        }),
      },
    },
    async (request) => {
      return adminControl.listAuditLogs({
        ...(request.query.action !== undefined ? { action: request.query.action } : {}),
        ...(request.query.entityType !== undefined ? { entityType: request.query.entityType } : {}),
        ...(request.query.search !== undefined ? { search: request.query.search } : {}),
        ...(request.query.limit !== undefined ? { limit: request.query.limit } : {}),
      });
    },
  );

  // --- System Health & Materialized View Refresh ---
  typedApp.get("/admin/system-health", { preHandler: [requireRole("ADMIN")] }, async () => {
    return adminControl.getSystemHealth();
  });

  typedApp.post("/admin/dashboards/refresh", { preHandler: [requireRole("ADMIN")] }, async () => {
    return dashboardAggregation.refreshMaterializedViews();
  });
}
