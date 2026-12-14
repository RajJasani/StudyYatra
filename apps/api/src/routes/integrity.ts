import type { PrismaClient } from "@prisma/client";
import {
  RequestCodingTokenSchema,
  ResolveIntegrityFlagSchema,
  SubmitCodeAnswerSchema,
  SubmitCodingSolveSchema,
  VerifyCodingProfileSchema,
  VoidXpEventSchema,
} from "@studyyatra/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "../lib/errors.js";
import { assertFacultySectionAccess, requireRole } from "../plugins/authGuard.js";
import type { AntiGamingService } from "../services/antiGamingService.js";
import type { CodingVerificationService } from "../services/codingVerificationService.js";
import type { DashboardAggregationService } from "../services/dashboardAggregationService.js";
import type { XpLedgerService } from "../services/xpLedgerService.js";

export async function registerIntegrityRoutes(
  app: FastifyInstance,
  params: {
    prisma?: PrismaClient;
    xpLedger: XpLedgerService;
    antiGaming: AntiGamingService;
    codingVerification: CodingVerificationService;
    dashboardAggregation?: DashboardAggregationService;
  },
): Promise<void> {
  const { prisma, xpLedger, antiGaming, codingVerification, dashboardAggregation } = params;
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  // --- Student XP Ledger History (includes neutral notices for voided rows) ---
  typedApp.get(
    "/me/xp-history",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError("Authentication required");
      return xpLedger.getStudentXpHistory(request.authUser.id);
    },
  );

  // --- Verified Coding Profile & Practice Routes ---
  typedApp.post(
    "/coding/profiles/token",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { body: RequestCodingTokenSchema },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError("Authentication required");
      const profile = await codingVerification.requestOwnershipToken({
        userId: request.authUser.id,
        platform: request.body.platform,
        handle: request.body.handle,
      });
      return { profile };
    },
  );

  typedApp.post(
    "/coding/profiles/verify",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { body: VerifyCodingProfileSchema },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError("Authentication required");
      const profile = await codingVerification.verifyOwnership({
        userId: request.authUser.id,
        platform: request.body.platform,
      });
      return { profile };
    },
  );

  typedApp.post(
    "/coding/submissions",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { body: SubmitCodingSolveSchema },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError("Authentication required");
      return codingVerification.submitVerifiedSolve({
        userId: request.authUser.id,
        platform: request.body.platform,
        externalProblemId: request.body.externalProblemId,
        problemTitle: request.body.problemTitle,
        difficulty: request.body.difficulty,
        ...(request.body.submissionUrl !== undefined
          ? { submissionUrl: request.body.submissionUrl }
          : {}),
        ...(request.body.codeSnippet !== undefined
          ? { codeSnippet: request.body.codeSnippet }
          : {}),
        ...(request.body.topicId !== undefined ? { topicId: request.body.topicId } : {}),
      });
    },
  );

  // --- Text / Code Similarity Anti-Gaming Submission ---
  typedApp.post(
    "/integrity/code-answers",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { body: SubmitCodeAnswerSchema },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError("Authentication required");
      return antiGaming.evaluateAndStoreCodeAnswer({
        userId: request.authUser.id,
        questionKey: request.body.questionKey,
        rawText: request.body.rawText,
      });
    },
  );

  // --- Admin / Faculty Override, Audit Queue & Anomaly Scan ---
  typedApp.post(
    "/faculty/xp-events/:id/void",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: VoidXpEventSchema,
      },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError("Authentication required");
      if (prisma && request.authUser.role === "FACULTY") {
        const target = await prisma.xpEvent.findUnique({
          where: { id: request.params.id },
          select: { id: true, userId: true },
        });
        if (!target) {
          throw new NotFoundError(`XP event '${request.params.id}' not found.`);
        }
        const student = await prisma.user.findUnique({
          where: { id: target.userId },
          select: { sectionId: true },
        });
        if (!student?.sectionId) {
          throw new ForbiddenError("You can only void XP events for your assigned sections.");
        }
        assertFacultySectionAccess(request.authUser, student.sectionId);
      }
      await xpLedger.voidXpEvent({
        eventId: request.params.id,
        voidedById: request.authUser.id,
        voidReason: request.body.voidReason,
      });
      if (dashboardAggregation) {
        await dashboardAggregation.invalidateCache();
      }
      return { voided: true, eventId: request.params.id };
    },
  );

  typedApp.post(
    "/faculty/coding-submissions/:id/approve",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: { params: z.object({ id: z.string().min(1) }) },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError("Authentication required");
      return codingVerification.approveManualSubmission({
        submissionId: request.params.id,
        facultyId: request.authUser.id,
      });
    },
  );

  typedApp.get(
    "/admin/integrity/queue",
    { preHandler: [requireRole("FACULTY", "ADMIN")] },
    async () => {
      return antiGaming.getAdminAuditQueue();
    },
  );

  typedApp.post(
    "/admin/integrity/scan",
    { preHandler: [requireRole("FACULTY", "ADMIN")] },
    async () => {
      const [clusters, spikes] = await Promise.all([
        antiGaming.detectAnswerSharingClusters(),
        antiGaming.detectXpSpikes(),
      ]);
      return { clusters, spikes };
    },
  );

  typedApp.post(
    "/admin/integrity/flags/:id/resolve",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: {
        params: z.object({ id: z.string().min(1) }),
        body: ResolveIntegrityFlagSchema,
      },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError("Authentication required");
      const flag = await antiGaming.resolveFlag({
        flagId: request.params.id,
        reviewerId: request.authUser.id,
        status: request.body.status,
        resolutionNote: request.body.resolutionNote,
      });
      if (dashboardAggregation) {
        await dashboardAggregation.invalidateCache();
      }
      return { flag };
    },
  );
}
