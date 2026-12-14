import type { PrismaClient } from "@prisma/client";
import {
  CreateBadgeRequestSchema,
  CreateQuestRequestSchema,
  UpdateNotificationPrefsSchema,
} from "@studyyatra/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { NotFoundError, UnauthorizedError, ValidationError } from "../lib/errors.js";
import { requireRole } from "../plugins/authGuard.js";
import type { BadgeEngine } from "../services/badgeEngine.js";
import { isValidIanaTimezone, type NotificationService } from "../services/notificationService.js";
import type { StreakService } from "../services/streakService.js";

export async function registerEngagementRoutes(
  app: FastifyInstance,
  params: {
    prisma: PrismaClient;
    streakService: StreakService;
    badgeEngine: BadgeEngine;
    notificationService: NotificationService;
  },
): Promise<void> {
  const { prisma, streakService, badgeEngine, notificationService } = params;
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  // --- Student Streaks, Chai Breaks, Badges & Quests ---
  typedApp.get(
    "/streaks/me",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const streak = await streakService.getStreakSummary(request.authUser.id);
      return { streak };
    },
  );

  typedApp.get(
    "/badges/me",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const [badges, quests] = await Promise.all([
        badgeEngine.listBadgesForStudent(request.authUser.id),
        badgeEngine.listQuestsForStudent(request.authUser.id),
      ]);
      return { badges, quests };
    },
  );

  // --- Notifications & Student Channel Preferences ---
  typedApp.get(
    "/notifications",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const [feed, preferences] = await Promise.all([
        notificationService.listForUser(request.authUser.id, 40),
        notificationService.getPreferences(request.authUser.id),
      ]);
      return {
        notifications: feed.notifications.map((n) => ({
          id: n.id,
          type: n.type,
          channel: n.channel,
          localDateKey: n.localDateKey,
          title: n.title,
          body: n.body,
          readAt: n.readAt?.toISOString() ?? null,
          createdAt: n.createdAt.toISOString(),
        })),
        unreadCount: feed.unreadCount,
        preferences,
      };
    },
  );

  typedApp.post(
    "/notifications/:id/read",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: {
        params: z.object({ id: z.string().min(1) }),
      },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const updated = await notificationService.markRead(request.authUser.id, request.params.id);
      if (!updated) {
        throw new NotFoundError("Notification not found");
      }
      return {
        notification: {
          id: updated.id,
          readAt: updated.readAt?.toISOString() ?? null,
        },
      };
    },
  );

  typedApp.post(
    "/notifications/read-all",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const markedCount = await notificationService.markAllRead(request.authUser.id);
      return { markedCount };
    },
  );

  typedApp.put(
    "/notifications/preferences",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: {
        body: UpdateNotificationPrefsSchema,
      },
    },
    async (request) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      if (request.body.timezone !== undefined && !isValidIanaTimezone(request.body.timezone)) {
        throw new ValidationError(`Invalid IANA timezone: ${request.body.timezone}`);
      }
      const preferences = await notificationService.updatePreferences(
        request.authUser.id,
        request.body,
      );
      return { preferences };
    },
  );

  // --- Faculty / Admin Badge & Quest Creator Routes ---
  typedApp.get(
    "/faculty/badges-and-quests",
    { preHandler: [requireRole("FACULTY", "ADMIN")] },
    async () => {
      const [badges, quests] = await Promise.all([
        prisma.badge.findMany({ orderBy: [{ category: "asc" }, { createdAt: "desc" }] }),
        prisma.quest.findMany({
          orderBy: { createdAt: "desc" },
          include: {
            course: { select: { id: true, code: true, title: true } },
            topic: { select: { id: true, weekNumber: true, stationCode: true, title: true } },
            badge: { select: { id: true, code: true, name: true, iconKey: true } },
          },
        }),
      ]);
      return { badges, quests };
    },
  );

  typedApp.post(
    "/faculty/badges",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: {
        body: CreateBadgeRequestSchema,
      },
    },
    async (request, reply) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const badge = await badgeEngine.createBadge(request.authUser.id, request.body);
      return reply.status(201).send({ badge });
    },
  );

  typedApp.post(
    "/faculty/quests",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: {
        body: CreateQuestRequestSchema,
      },
    },
    async (request, reply) => {
      if (!request.authUser) {
        throw new UnauthorizedError("Authentication required");
      }
      const quest = await badgeEngine.createQuest(request.authUser.id, request.body);
      return reply.status(201).send({ quest });
    },
  );
}
