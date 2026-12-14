import type { Prisma, PrismaClient } from "@prisma/client";
import type { Difficulty, QuestionLanguage } from "@studyyatra/shared";
import { Queue, Worker, type Job } from "bullmq";
import { NotFoundError } from "../lib/errors.js";
import type { LlmProvider } from "../services/llmProvider.js";

export const QUESTION_GEN_QUEUE_NAME = "studyyatra-question-generation";

export interface QuestionGenJobData {
  topicId: string;
  difficulty: Difficulty;
  language: QuestionLanguage;
  count: number;
  requestedById: string;
}

export interface QuestionGenEnqueuer {
  enqueue(data: QuestionGenJobData): Promise<{ jobId: string }>;
}

export async function processQuestionGenerationJob(
  prisma: PrismaClient,
  llmProvider: LlmProvider,
  jobData: QuestionGenJobData,
): Promise<{ createdQuestionIds: string[] }> {
  const topic = await prisma.topic.findUnique({
    where: { id: jobData.topicId },
    include: {
      course: { select: { id: true, title: true } },
    },
  });

  if (!topic) {
    throw new NotFoundError(`Syllabus topic '${jobData.topicId}' not found`);
  }

  const drafts = await llmProvider.generateSyllabusQuestions({
    courseTitle: topic.course.title,
    topicTitle: topic.title,
    weekNumber: topic.weekNumber,
    syllabusDescription: topic.description,
    difficulty: jobData.difficulty,
    language: jobData.language,
    count: jobData.count,
  });

  const createdIds = await prisma.$transaction(async (tx) => {
    const ids: string[] = [];

    for (const draft of drafts.slice(0, jobData.count)) {
      const snapshot = {
        prompt: draft.prompt,
        options: draft.options,
        correctOptionIndex: draft.correctOptionIndex,
        explanation: draft.explanation,
        explanationHi: draft.explanationHi ?? null,
        explanationHinglish: draft.explanationHinglish ?? null,
      };

      const created = await tx.question.create({
        data: {
          topicId: topic.id,
          difficulty: jobData.difficulty,
          language: jobData.language,
          prompt: draft.prompt,
          optionsJson: draft.options as Prisma.InputJsonValue,
          correctOptionIndex: draft.correctOptionIndex,
          explanation: draft.explanation,
          explanationHi: draft.explanationHi ?? null,
          explanationHinglish: draft.explanationHinglish ?? null,
          status: "DRAFT",
          source: "AI",
          aiOriginalJson: snapshot as Prisma.InputJsonValue,
          createdById: jobData.requestedById,
        },
        select: { id: true },
      });
      ids.push(created.id);
    }

    await tx.auditLog.create({
      data: {
        actorId: jobData.requestedById,
        action: "AI_QUESTIONS_GENERATED",
        entityType: "Topic",
        entityId: topic.id,
        metadata: {
          provider: llmProvider.providerName,
          count: ids.length,
          difficulty: jobData.difficulty,
          language: jobData.language,
        },
      },
    });

    return ids;
  });

  return { createdQuestionIds: createdIds };
}

export class BullMqQuestionEnqueuer implements QuestionGenEnqueuer {
  private readonly queue: Queue<QuestionGenJobData>;

  constructor(redisUrl: string) {
    this.queue = new Queue<QuestionGenJobData>(QUESTION_GEN_QUEUE_NAME, {
      connection: { url: redisUrl },
    });
  }

  public async enqueue(data: QuestionGenJobData): Promise<{ jobId: string }> {
    const job = await this.queue.add("generate-syllabus-questions", data, {
      attempts: 2,
      removeOnComplete: 100,
      removeOnFail: 100,
    });
    return { jobId: job.id ?? "queued" };
  }

  public async close(): Promise<void> {
    await this.queue.close();
  }
}

export function startQuestionGenWorker(
  prisma: PrismaClient,
  redisUrl: string,
  llmProvider: LlmProvider,
): Worker<QuestionGenJobData> {
  return new Worker<QuestionGenJobData>(
    QUESTION_GEN_QUEUE_NAME,
    async (job: Job<QuestionGenJobData>) => {
      return processQuestionGenerationJob(prisma, llmProvider, job.data);
    },
    {
      connection: { url: redisUrl },
      concurrency: 3,
    },
  );
}
