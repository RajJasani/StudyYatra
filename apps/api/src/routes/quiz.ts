import type { PrismaClient } from "@prisma/client";
import {
  CreateManualQuestionSchema,
  GenerateQuestionsRequestSchema,
  PracticeRevisionRequestSchema,
  QuestionUploadRequestSchema,
  ReviewQuestionRequestSchema,
  StartDailyQuizRequestSchema,
  SubmitQuizAnswerRequestSchema,
} from "@studyyatra/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { sha256Hex } from "../lib/crypto.js";
import { UnauthorizedError } from "../lib/errors.js";
import { requireRole } from "../plugins/authGuard.js";
import type { AntiGamingService } from "../services/antiGamingService.js";
import type { DailyQuizService } from "../services/dailyQuizService.js";
import { CSV_TEMPLATE_STRING, type QuestionBankService } from "../services/questionBankService.js";
import type { QuestionGenEnqueuer } from "../workers/questionGenWorker.js";

function extractDeviceFingerprint(headers: Record<string, unknown>): string {
  const devId = headers["x-device-id"];
  if (typeof devId === "string" && devId.trim().length > 0) {
    return devId.trim().slice(0, 64);
  }
  const ua = typeof headers["user-agent"] === "string" ? headers["user-agent"] : "unknown";
  return `ua:${sha256Hex(ua).slice(0, 16)}`;
}

export async function registerQuizRoutes(
  app: FastifyInstance,
  params: {
    prisma: PrismaClient;
    questionBank: QuestionBankService;
    dailyQuiz: DailyQuizService;
    antiGaming?: AntiGamingService;
    questionGenEnqueuer?: QuestionGenEnqueuer;
  },
): Promise<void> {
  const { prisma, questionBank, dailyQuiz, antiGaming, questionGenEnqueuer } = params;
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  // --- Faculty Question Bank & AI Approval Routes ---
  typedApp.get("/faculty/courses", { preHandler: [requireRole("FACULTY", "ADMIN")] }, async () => {
    const courses = await prisma.course.findMany({
      orderBy: { code: "asc" },
      include: {
        topics: {
          orderBy: { weekNumber: "asc" },
          select: { id: true, weekNumber: true, stationCode: true, title: true },
        },
      },
    });
    return { courses };
  });

  typedApp.get(
    "/faculty/questions/template",
    { preHandler: [requireRole("FACULTY", "ADMIN")] },
    async () => {
      return {
        csvTemplate: CSV_TEMPLATE_STRING,
        jsonExample: [
          {
            courseCode: "PY101",
            weekNumber: 1,
            difficulty: "EASY",
            language: "en",
            prompt: "What is the output of 7 // 2 in Python 3?",
            options: ["3.5", "3", "4", "Error"],
            correctOptionIndex: 1,
            explanation: "Floor division returns integer quotient 3.",
            explanationHi: "फ्लोर डिवीज़न पूर्णांक 3 देता है।",
            explanationHinglish: "Floor division integer 3 return karta hai.",
          },
        ],
      };
    },
  );

  typedApp.post(
    "/faculty/questions",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: { body: CreateManualQuestionSchema },
    },
    async (request, reply) => {
      if (!request.authUser) throw new UnauthorizedError();
      const question = await questionBank.createManualQuestion(request.body, request.authUser.id);
      return reply.status(201).send({ question });
    },
  );

  typedApp.post(
    "/faculty/questions/upload",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: { body: QuestionUploadRequestSchema },
    },
    async (request, reply) => {
      if (!request.authUser) throw new UnauthorizedError();
      const result = await questionBank.uploadQuestionBank({
        format: request.body.format,
        content: request.body.content,
        createdById: request.authUser.id,
        publishImmediately: request.body.publishImmediately,
      });
      return reply.status(201).send(result);
    },
  );

  typedApp.post(
    "/faculty/questions/generate",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: { body: GenerateQuestionsRequestSchema },
    },
    async (request, reply) => {
      if (!request.authUser) throw new UnauthorizedError();
      if (!questionGenEnqueuer) {
        return reply.status(503).send({
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "AI question generation queue is not configured.",
            requestId: request.id,
          },
        });
      }

      const queued = await questionGenEnqueuer.enqueue({
        topicId: request.body.topicId,
        difficulty: request.body.difficulty,
        language: request.body.language,
        count: request.body.count,
        requestedById: request.authUser.id,
      });

      return reply.status(202).send({
        jobId: queued.jobId,
        status: "QUEUED",
      });
    },
  );

  typedApp.get(
    "/faculty/questions/review-queue",
    { preHandler: [requireRole("FACULTY", "ADMIN")] },
    async () => {
      return questionBank.getReviewQueue();
    },
  );

  typedApp.post(
    "/faculty/questions/:questionId/review",
    {
      preHandler: [requireRole("FACULTY", "ADMIN")],
      schema: {
        params: z.object({ questionId: z.string().min(1) }),
        body: ReviewQuestionRequestSchema,
      },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError();
      const question = await questionBank.reviewQuestion(
        request.params.questionId,
        request.body,
        request.authUser.id,
      );
      return { question };
    },
  );

  // --- Student Daily Quiz & Spaced Repetition Review Routes ---
  typedApp.get(
    "/quiz/courses",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async () => {
      const courses = await prisma.course.findMany({
        orderBy: { code: "asc" },
        select: { id: true, code: true, title: true, routeName: true, routeColor: true },
      });
      return { courses };
    },
  );

  typedApp.post(
    "/quiz/daily/start",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { body: StartDailyQuizRequestSchema },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError();
      if (antiGaming) {
        await antiGaming.checkQuizSpamRateLimit({
          userId: request.authUser.id,
          ip: request.ip,
          deviceFingerprint: extractDeviceFingerprint(request.headers),
          action: "start",
        });
      }
      return dailyQuiz.startOrResumeDailyQuiz({
        userId: request.authUser.id,
        ...(request.body.courseId ? { courseId: request.body.courseId } : {}),
        ...(request.body.weekNumber ? { weekNumber: request.body.weekNumber } : {}),
      });
    },
  );

  typedApp.get(
    "/quiz/daily/current",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError();
      return dailyQuiz.getCurrentDailyQuiz(request.authUser.id);
    },
  );

  typedApp.post(
    "/quiz/daily/:attemptId/answer",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: {
        params: z.object({ attemptId: z.string().min(1) }),
        body: SubmitQuizAnswerRequestSchema,
      },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError();
      if (antiGaming) {
        await antiGaming.checkQuizSpamRateLimit({
          userId: request.authUser.id,
          ip: request.ip,
          deviceFingerprint: extractDeviceFingerprint(request.headers),
          action: "answer",
        });
      }
      const res = await dailyQuiz.submitAnswer({
        attemptId: request.params.attemptId,
        userId: request.authUser.id,
        questionId: request.body.questionId,
        selectedIndex: request.body.selectedIndex,
        responseTimeMs: request.body.responseTimeMs,
        copyPasteDetected: request.body.copyPasteDetected,
      });
      if (antiGaming) {
        await antiGaming.evaluateQuizResponseAnomaly({
          userId: request.authUser.id,
          attemptId: request.params.attemptId,
          questionId: request.body.questionId,
          responseTimeMs: request.body.responseTimeMs,
          copyPasteDetected: request.body.copyPasteDetected,
        });
      }
      return res;
    },
  );

  typedApp.get(
    "/quiz/review",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError();
      return dailyQuiz.getReviewAndRevisionQueue(request.authUser.id);
    },
  );

  typedApp.post(
    "/quiz/review/:questionId/bookmark",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: { params: z.object({ questionId: z.string().min(1) }) },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError();
      const item = await dailyQuiz.bookmarkForRevision(
        request.authUser.id,
        request.params.questionId,
      );
      return { item };
    },
  );

  typedApp.post(
    "/quiz/review/:questionId/practice",
    {
      preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")],
      schema: {
        params: z.object({ questionId: z.string().min(1) }),
        body: PracticeRevisionRequestSchema,
      },
    },
    async (request) => {
      if (!request.authUser) throw new UnauthorizedError();
      return dailyQuiz.practiceRevisionItem(
        request.authUser.id,
        request.params.questionId,
        request.body.selectedIndex,
      );
    },
  );
}
