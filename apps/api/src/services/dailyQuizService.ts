import { Prisma, type PrismaClient } from "@prisma/client";
import type { Difficulty, SanitizedQuizQuestion } from "@studyyatra/shared";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../lib/errors.js";
import type { XpLedgerService } from "./xpLedgerService.js";

const LEITNER_INTERVAL_DAYS = [1, 3, 7, 14, 30] as const;

export interface QuizQuestionPublicRow {
  id: string;
  difficulty: Difficulty;
  language: "en" | "hi" | "hinglish";
  prompt: string;
  optionsJson: unknown;
  correctOptionIndex: number;
  explanation: string;
  explanationHi: string | null;
  explanationHinglish: string | null;
  status: string;
  topic: {
    title: string;
    stationCode: string;
    weekNumber: number;
  };
}

function getUtcDateOnly(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function sanitizeQuestion(q: QuizQuestionPublicRow, index: number): SanitizedQuizQuestion {
  return {
    id: q.id,
    index,
    topicTitle: q.topic.title,
    stationCode: q.topic.stationCode,
    difficulty: q.difficulty,
    language: q.language,
    prompt: q.prompt,
    options: Array.isArray(q.optionsJson) ? (q.optionsJson as string[]) : [],
  };
}

function buildExplanations(q: QuizQuestionPublicRow): {
  en: string;
  hi: string;
  hinglish: string;
} {
  return {
    en: q.explanation,
    hi: q.explanationHi ?? q.explanation,
    hinglish: q.explanationHinglish ?? q.explanation,
  };
}

function selectAdaptiveQuestions(
  pool: QuizQuestionPublicRow[],
  recentAnswers: { isCorrect: boolean }[],
): QuizQuestionPublicRow[] {
  const approvedOnly = pool.filter((q) => q.status === "APPROVED");
  if (approvedOnly.length === 0) {
    return [];
  }

  let targetMix: Record<Difficulty, number>;
  if (recentAnswers.length === 0) {
    targetMix = { EASY: 2, MEDIUM: 2, HARD: 0 };
  } else {
    const correct = recentAnswers.filter((a) => a.isCorrect).length;
    const accuracy = correct / recentAnswers.length;
    if (accuracy < 0.5) {
      // Supportive adaptive mix: build confidence, never punishing
      targetMix = { EASY: 3, MEDIUM: 1, HARD: 0 };
    } else if (accuracy < 0.8) {
      targetMix = { EASY: 1, MEDIUM: 2, HARD: 1 };
    } else {
      targetMix = { EASY: 1, MEDIUM: 2, HARD: 2 };
    }
  }

  const chosen: QuizQuestionPublicRow[] = [];
  const usedIds = new Set<string>();

  for (const difficulty of ["EASY", "MEDIUM", "HARD"] as const) {
    const needed = targetMix[difficulty];
    const matching = approvedOnly.filter((q) => q.difficulty === difficulty && !usedIds.has(q.id));
    for (const q of matching.slice(0, needed)) {
      chosen.push(q);
      usedIds.add(q.id);
    }
  }

  const desiredTotal = Math.min(
    5,
    Math.max(
      3,
      Object.values(targetMix).reduce((a, b) => a + b, 0),
    ),
  );
  for (const fallback of approvedOnly) {
    if (chosen.length >= desiredTotal) break;
    if (!usedIds.has(fallback.id)) {
      chosen.push(fallback);
      usedIds.add(fallback.id);
    }
  }

  return chosen.slice(0, 5);
}

export class DailyQuizService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly xpLedger: XpLedgerService,
    private readonly defaultSyllabusWeek: number,
  ) {}

  public async startOrResumeDailyQuiz(params: {
    userId: string;
    courseId?: string;
    weekNumber?: number;
    now?: Date;
  }) {
    const now = params.now ?? new Date();
    const quizDate = getUtcDateOnly(now);

    const existingAttempt = await this.prisma.quizAttempt.findUnique({
      where: {
        userId_quizDate: {
          userId: params.userId,
          quizDate,
        },
      },
      include: {
        answers: {
          select: { questionId: true, isCorrect: true },
        },
      },
    });

    if (existingAttempt) {
      if (existingAttempt.completedAt !== null) {
        throw new ConflictError(
          "You have already completed today's Daily Quiz. Come back tomorrow!",
        );
      }

      const questionIds = existingAttempt.questionIdsJson as string[];
      const answeredIds = new Set(existingAttempt.answers.map((a) => a.questionId));
      const nextIndex = questionIds.findIndex((id) => !answeredIds.has(id));
      const nextQuestionId = nextIndex >= 0 ? questionIds[nextIndex] : undefined;

      if (!nextQuestionId) {
        return {
          attemptId: existingAttempt.id,
          quizDate: quizDate.toISOString().slice(0, 10),
          totalQuestions: existingAttempt.questionCount,
          currentIndex: existingAttempt.questionCount,
          completed: true,
          currentQuestion: null,
        };
      }

      const question = await this.prisma.question.findUnique({
        where: { id: nextQuestionId },
        include: {
          topic: { select: { title: true, stationCode: true, weekNumber: true } },
        },
      });

      if (!question || question.status !== "APPROVED") {
        throw new NotFoundError("Next approved quiz question not found");
      }

      return {
        attemptId: existingAttempt.id,
        quizDate: quizDate.toISOString().slice(0, 10),
        totalQuestions: existingAttempt.questionCount,
        currentIndex: nextIndex,
        completed: false,
        currentQuestion: sanitizeQuestion(question, nextIndex),
      };
    }

    const targetCourse = params.courseId
      ? await this.prisma.course.findUnique({ where: { id: params.courseId } })
      : await this.prisma.course.findFirst({ orderBy: { code: "asc" } });

    if (!targetCourse) {
      throw new NotFoundError("No active course found for Daily Quiz");
    }

    const weekNumber = params.weekNumber ?? this.defaultSyllabusWeek;

    const [weekPool, recentAnswers] = await Promise.all([
      this.prisma.question.findMany({
        where: {
          status: "APPROVED",
          topic: {
            courseId: targetCourse.id,
            weekNumber: { lte: weekNumber },
          },
        },
        include: {
          topic: { select: { title: true, stationCode: true, weekNumber: true } },
        },
        orderBy: [{ createdAt: "asc" }],
      }),
      this.prisma.quizAnswer.findMany({
        where: { userId: params.userId },
        orderBy: { answeredAt: "desc" },
        take: 15,
        select: { isCorrect: true },
      }),
    ]);

    // Prioritize current week's topics first, then earlier taught weeks
    const sortedPool = [...weekPool].sort((a, b) => {
      const aExact = a.topic.weekNumber === weekNumber ? 0 : 1;
      const bExact = b.topic.weekNumber === weekNumber ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      return b.topic.weekNumber - a.topic.weekNumber;
    });

    const selectedQuestions = selectAdaptiveQuestions(sortedPool, recentAnswers);
    if (selectedQuestions.length < 3) {
      throw new ValidationError(
        "At least 3 faculty-approved questions from taught syllabus topics are required to start the Daily Quiz.",
      );
    }

    const questionIds = selectedQuestions.map((q) => q.id);

    let createdAttempt;
    try {
      createdAttempt = await this.prisma.quizAttempt.create({
        data: {
          userId: params.userId,
          courseId: targetCourse.id,
          quizDate,
          questionCount: questionIds.length,
          questionIdsJson: questionIds as Prisma.InputJsonValue,
          correctCount: 0,
        },
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictError("Daily Quiz already started or completed for today.");
      }
      throw error;
    }

    const firstQuestion = selectedQuestions[0];
    if (!firstQuestion) {
      throw new ValidationError("Unable to load initial quiz question");
    }

    return {
      attemptId: createdAttempt.id,
      quizDate: quizDate.toISOString().slice(0, 10),
      totalQuestions: createdAttempt.questionCount,
      currentIndex: 0,
      completed: false,
      currentQuestion: sanitizeQuestion(firstQuestion, 0),
    };
  }

  public async getCurrentDailyQuiz(userId: string, now = new Date()) {
    const quizDate = getUtcDateOnly(now);
    const attempt = await this.prisma.quizAttempt.findUnique({
      where: {
        userId_quizDate: { userId, quizDate },
      },
      include: {
        answers: {
          select: { questionId: true, isCorrect: true },
        },
      },
    });

    if (!attempt) {
      return {
        started: false,
        completed: false,
        quizDate: quizDate.toISOString().slice(0, 10),
      };
    }

    if (attempt.completedAt !== null) {
      return {
        started: true,
        completed: true,
        attemptId: attempt.id,
        quizDate: quizDate.toISOString().slice(0, 10),
        totalQuestions: attempt.questionCount,
        correctCount: attempt.correctCount,
      };
    }

    const questionIds = attempt.questionIdsJson as string[];
    const answeredIds = new Set(attempt.answers.map((a) => a.questionId));
    const nextIndex = questionIds.findIndex((id) => !answeredIds.has(id));
    const nextQuestionId = nextIndex >= 0 ? questionIds[nextIndex] : undefined;

    if (!nextQuestionId) {
      return {
        started: true,
        completed: true,
        attemptId: attempt.id,
        quizDate: quizDate.toISOString().slice(0, 10),
        totalQuestions: attempt.questionCount,
        correctCount: attempt.correctCount,
      };
    }

    const question = await this.prisma.question.findUnique({
      where: { id: nextQuestionId },
      include: {
        topic: { select: { title: true, stationCode: true, weekNumber: true } },
      },
    });

    if (!question || question.status !== "APPROVED") {
      throw new NotFoundError("Approved question not found");
    }

    return {
      started: true,
      completed: false,
      attemptId: attempt.id,
      quizDate: quizDate.toISOString().slice(0, 10),
      totalQuestions: attempt.questionCount,
      currentIndex: nextIndex,
      currentQuestion: sanitizeQuestion(question, nextIndex),
    };
  }

  public async submitAnswer(params: {
    attemptId: string;
    userId: string;
    questionId: string;
    selectedIndex: number;
    responseTimeMs: number;
    copyPasteDetected: boolean;
    now?: Date;
  }) {
    const now = params.now ?? new Date();
    const attempt = await this.prisma.quizAttempt.findUnique({
      where: { id: params.attemptId },
      include: {
        answers: { select: { questionId: true, isCorrect: true } },
      },
    });

    if (!attempt) {
      throw new NotFoundError(`Quiz attempt '${params.attemptId}' not found`);
    }
    if (attempt.userId !== params.userId) {
      throw new ForbiddenError("Cannot submit answers for another student's quiz attempt.");
    }
    if (attempt.completedAt !== null) {
      throw new ConflictError("This Daily Quiz attempt has already been completed.");
    }

    const questionIds = attempt.questionIdsJson as string[];
    const answeredSet = new Set(attempt.answers.map((a) => a.questionId));
    const expectedIndex = questionIds.findIndex((id) => !answeredSet.has(id));
    const expectedQuestionId = expectedIndex >= 0 ? questionIds[expectedIndex] : undefined;

    if (!expectedQuestionId || expectedQuestionId !== params.questionId) {
      throw new ValidationError("Questions must be answered one at a time in sequence.");
    }

    const question = await this.prisma.question.findUnique({
      where: { id: params.questionId },
      include: {
        topic: { select: { title: true, stationCode: true, weekNumber: true } },
      },
    });

    if (!question || question.status !== "APPROVED") {
      throw new NotFoundError("Approved question not found");
    }

    const options = Array.isArray(question.optionsJson) ? (question.optionsJson as string[]) : [];
    if (params.selectedIndex < 0 || params.selectedIndex >= options.length) {
      throw new ValidationError("Selected answer index is out of range");
    }

    const isCorrect = params.selectedIndex === question.correctOptionIndex;
    const antiGamingFlags: string[] = [];
    if (attempt.flaggedReason) antiGamingFlags.push(attempt.flaggedReason);
    if (params.copyPasteDetected && !antiGamingFlags.includes("COPY_PASTE")) {
      antiGamingFlags.push("COPY_PASTE");
    }
    if (params.responseTimeMs < 1500 && !antiGamingFlags.includes("FAST_RESPONSE")) {
      antiGamingFlags.push("FAST_RESPONSE");
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.quizAnswer.create({
          data: {
            attemptId: attempt.id,
            questionId: question.id,
            userId: params.userId,
            selectedIndex: params.selectedIndex,
            isCorrect,
            responseTimeMs: params.responseTimeMs,
            copyPasteDetected: params.copyPasteDetected,
            answeredAt: now,
          },
        });

        if (!isCorrect) {
          const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
          await tx.revisionItem.upsert({
            where: {
              userId_questionId: {
                userId: params.userId,
                questionId: question.id,
              },
            },
            update: {
              box: 1,
              intervalDays: 1,
              nextReviewAt: tomorrow,
              lastWrongAt: now,
            },
            create: {
              userId: params.userId,
              questionId: question.id,
              box: 1,
              intervalDays: 1,
              nextReviewAt: tomorrow,
              lastWrongAt: now,
            },
          });
        }

        if (antiGamingFlags.length > 0) {
          await tx.quizAttempt.update({
            where: { id: attempt.id },
            data: { flaggedReason: antiGamingFlags.join(",") },
          });
        }
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictError("This question has already been answered in this attempt.");
      }
      throw error;
    }

    const updatedAnswersCount = attempt.answers.length + 1;
    const totalCorrect = attempt.correctCount + (isCorrect ? 1 : 0);
    const explanations = buildExplanations(question);

    if (updatedAnswersCount < attempt.questionCount) {
      await this.prisma.quizAttempt.update({
        where: { id: attempt.id },
        data: { correctCount: totalCorrect },
      });

      const nextIndex = updatedAnswersCount;
      const nextQuestionId = questionIds[nextIndex];
      const nextQuestion = nextQuestionId
        ? await this.prisma.question.findUnique({
            where: { id: nextQuestionId },
            include: {
              topic: { select: { title: true, stationCode: true, weekNumber: true } },
            },
          })
        : null;

      return {
        isCorrect,
        correctOptionIndex: question.correctOptionIndex,
        explanations,
        completed: false,
        nextQuestion: nextQuestion ? sanitizeQuestion(nextQuestion, nextIndex) : null,
      };
    }

    // Final question: atomic conditional update prevents concurrent double-completion XP awards
    const completion = await this.prisma.quizAttempt.updateMany({
      where: {
        id: attempt.id,
        completedAt: null,
      },
      data: {
        completedAt: now,
        correctCount: totalCorrect,
      },
    });

    if (completion.count !== 1) {
      throw new ConflictError("Daily Quiz already finalized by a concurrent submission.");
    }

    const quizDateIso = attempt.quizDate.toISOString().slice(0, 10);
    const xpResult = await this.xpLedger.awardXpForEvent({
      userId: params.userId,
      ruleKey: "DAILY_QUIZ",
      sourceType: "QUIZ_ATTEMPT",
      sourceId: quizDateIso,
      verifiedSource: true,
      payload: {
        correctCount: totalCorrect,
        totalQuestions: attempt.questionCount,
      },
      occurredAt: now,
    });

    return {
      isCorrect,
      correctOptionIndex: question.correctOptionIndex,
      explanations,
      completed: true,
      nextQuestion: null,
      summary: {
        correctCount: totalCorrect,
        totalQuestions: attempt.questionCount,
        xpAwarded: xpResult.awarded ? xpResult.amount : 0,
        xpReason: xpResult.reason,
      },
    };
  }

  public async getReviewAndRevisionQueue(userId: string) {
    const [wrongAnswers, revisionItems] = await Promise.all([
      this.prisma.quizAnswer.findMany({
        where: { userId, isCorrect: false },
        orderBy: { answeredAt: "desc" },
        take: 30,
        include: {
          question: {
            include: {
              topic: { select: { title: true, stationCode: true, weekNumber: true } },
            },
          },
        },
      }),
      this.prisma.revisionItem.findMany({
        where: { userId },
        orderBy: { nextReviewAt: "asc" },
        include: {
          question: {
            include: {
              topic: { select: { title: true, stationCode: true, weekNumber: true } },
            },
          },
        },
      }),
    ]);

    return {
      wrongAnswers: wrongAnswers.map((wa) => ({
        answerId: wa.id,
        questionId: wa.questionId,
        selectedIndex: wa.selectedIndex,
        correctOptionIndex: wa.question.correctOptionIndex,
        answeredAt: wa.answeredAt.toISOString(),
        prompt: wa.question.prompt,
        options: wa.question.optionsJson as string[],
        topicTitle: wa.question.topic.title,
        stationCode: wa.question.topic.stationCode,
        explanations: buildExplanations(wa.question),
      })),
      revisionQueue: revisionItems.map((item) => ({
        id: item.id,
        questionId: item.questionId,
        box: item.box,
        intervalDays: item.intervalDays,
        nextReviewAt: item.nextReviewAt.toISOString(),
        isDue: item.nextReviewAt.getTime() <= Date.now(),
        prompt: item.question.prompt,
        options: item.question.optionsJson as string[],
        topicTitle: item.question.topic.title,
        stationCode: item.question.topic.stationCode,
        explanations: buildExplanations(item.question),
      })),
    };
  }

  public async bookmarkForRevision(userId: string, questionId: string) {
    const answered = await this.prisma.quizAnswer.findFirst({
      where: { userId, questionId },
      select: { id: true },
    });
    if (!answered) {
      throw new ForbiddenError(
        "Only questions you have already answered can be added to Revise Later.",
      );
    }

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return this.prisma.revisionItem.upsert({
      where: { userId_questionId: { userId, questionId } },
      update: { nextReviewAt: tomorrow },
      create: {
        userId,
        questionId,
        box: 1,
        intervalDays: 1,
        nextReviewAt: tomorrow,
      },
    });
  }

  public async practiceRevisionItem(userId: string, questionId: string, selectedIndex: number) {
    const item = await this.prisma.revisionItem.findUnique({
      where: { userId_questionId: { userId, questionId } },
      include: {
        question: {
          include: {
            topic: { select: { title: true, stationCode: true, weekNumber: true } },
          },
        },
      },
    });

    if (!item) {
      throw new NotFoundError("Revision item not found in your Revise Later queue");
    }

    const isCorrect = selectedIndex === item.question.correctOptionIndex;
    const nextBox = isCorrect ? Math.min(LEITNER_INTERVAL_DAYS.length, item.box + 1) : 1;
    const intervalDays = LEITNER_INTERVAL_DAYS[nextBox - 1] ?? 1;
    const now = new Date();
    const nextReviewAt = new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000);

    await this.prisma.revisionItem.update({
      where: { id: item.id },
      data: {
        box: nextBox,
        intervalDays,
        nextReviewAt,
        lastReviewedAt: now,
        ...(isCorrect ? {} : { lastWrongAt: now }),
      },
    });

    return {
      isCorrect,
      correctOptionIndex: item.question.correctOptionIndex,
      explanations: buildExplanations(item.question),
      box: nextBox,
      intervalDays,
      nextReviewAt: nextReviewAt.toISOString(),
    };
  }
}
