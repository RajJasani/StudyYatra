import type { Prisma, PrismaClient } from "@prisma/client";
import {
  DifficultySchema,
  QuestionLanguageSchema,
  type CreateManualQuestionSchema,
  type ReviewQuestionRequestSchema,
} from "@studyyatra/shared";
import { z } from "zod";
import { NotFoundError, ValidationError } from "../lib/errors.js";

export interface RowValidationError {
  rowNumber: number;
  field: string;
  message: string;
}

const UploadedItemSchema = z
  .object({
    courseCode: z.string().trim().min(1),
    weekNumber: z.coerce.number().int().min(1).max(12),
    difficulty: DifficultySchema,
    language: QuestionLanguageSchema,
    prompt: z.string().trim().min(8).max(2000),
    options: z.array(z.string().trim().min(1)).min(2).max(6),
    correctOptionIndex: z.coerce.number().int().nonnegative(),
    explanation: z.string().trim().min(5).max(2000),
    explanationHi: z.string().trim().max(2000).optional(),
    explanationHinglish: z.string().trim().max(2000).optional(),
  })
  .refine((item) => item.correctOptionIndex < item.options.length, {
    message: "correctOptionIndex must be less than options length",
    path: ["correctOptionIndex"],
  });

const REQUIRED_CSV_HEADERS = [
  "courseCode",
  "weekNumber",
  "difficulty",
  "language",
  "prompt",
  "optionA",
  "optionB",
  "optionC",
  "optionD",
  "correctOptionIndex",
  "explanation",
] as const;

export const CSV_TEMPLATE_STRING = [
  "courseCode,weekNumber,difficulty,language,prompt,optionA,optionB,optionC,optionD,correctOptionIndex,explanation,explanationHi,explanationHinglish",
  'PY101,1,EASY,en,"What is the output of 7 // 2 in Python 3?",3.5,3,4,Error,1,"Floor division returns integer quotient 3.","फ्लोर डिवीज़न पूर्णांक 3 देता है।","Floor division integer 3 return karta hai."',
].join("\n");

export function parseCsvRecords(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  const input = csvText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === undefined) continue;

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\n") {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim().length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

export class QuestionBankService {
  constructor(private readonly prisma: PrismaClient) {}

  public async createManualQuestion(
    input: z.infer<typeof CreateManualQuestionSchema>,
    createdById: string,
  ) {
    const topic = await this.prisma.topic.findUnique({
      where: { id: input.topicId },
      select: { id: true },
    });
    if (!topic) {
      throw new NotFoundError(`Topic '${input.topicId}' not found`);
    }

    const status = input.publishImmediately ? "APPROVED" : "DRAFT";

    return this.prisma.question.create({
      data: {
        topicId: input.topicId,
        difficulty: input.difficulty,
        language: input.language,
        prompt: input.prompt,
        optionsJson: input.options as Prisma.InputJsonValue,
        correctOptionIndex: input.correctOptionIndex,
        explanation: input.explanation,
        explanationHi: input.explanationHi ?? null,
        explanationHinglish: input.explanationHinglish ?? null,
        status,
        source: "MANUAL",
        createdById,
        reviewedById: status === "APPROVED" ? createdById : null,
        reviewedAt: status === "APPROVED" ? new Date() : null,
      },
    });
  }

  public async uploadQuestionBank(params: {
    format: "csv" | "json";
    content: string;
    createdById: string;
    publishImmediately: boolean;
  }): Promise<{ insertedCount: number }> {
    const errors: RowValidationError[] = [];
    const candidateRows: { rowNumber: number; raw: Record<string, unknown> }[] = [];

    if (params.format === "json") {
      let parsed: unknown;
      try {
        parsed = JSON.parse(params.content);
      } catch {
        throw new ValidationError("Invalid JSON payload", {
          errors: [{ rowNumber: 1, field: "content", message: "Malformed JSON syntax" }],
        });
      }

      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new ValidationError("JSON upload must be a non-empty array of questions", {
          errors: [
            {
              rowNumber: 1,
              field: "content",
              message: "Expected a non-empty JSON array",
            },
          ],
        });
      }

      parsed.forEach((item, idx) => {
        candidateRows.push({
          rowNumber: idx + 1,
          raw: (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>,
        });
      });
    } else {
      const records = parseCsvRecords(params.content);
      if (records.length < 2) {
        throw new ValidationError("CSV must contain a header row and at least one question row", {
          errors: [
            {
              rowNumber: 1,
              field: "csv",
              message: "Header row and at least one data row required",
            },
          ],
        });
      }

      const headerRow = (records[0] ?? []).map((h) => h.trim());
      for (const requiredHeader of REQUIRED_CSV_HEADERS) {
        if (!headerRow.includes(requiredHeader)) {
          errors.push({
            rowNumber: 1,
            field: requiredHeader,
            message: `Missing required CSV column '${requiredHeader}'`,
          });
        }
      }

      if (errors.length > 0) {
        throw new ValidationError("CSV template header validation failed", { errors });
      }

      for (let r = 1; r < records.length; r++) {
        const row = records[r] ?? [];
        const record: Record<string, string> = {};
        headerRow.forEach((col, colIdx) => {
          record[col] = (row[colIdx] ?? "").trim();
        });

        const options = [
          record.optionA ?? "",
          record.optionB ?? "",
          record.optionC ?? "",
          record.optionD ?? "",
        ].filter((opt) => opt.length > 0);

        candidateRows.push({
          rowNumber: r + 1,
          raw: {
            courseCode: record.courseCode ?? "",
            weekNumber: record.weekNumber ?? "",
            difficulty: record.difficulty ?? "",
            language: record.language ?? "",
            prompt: record.prompt ?? "",
            options,
            correctOptionIndex: record.correctOptionIndex ?? "",
            explanation: record.explanation ?? "",
            ...(record.explanationHi ? { explanationHi: record.explanationHi } : {}),
            ...(record.explanationHinglish
              ? { explanationHinglish: record.explanationHinglish }
              : {}),
          },
        });
      }
    }

    const courses = await this.prisma.course.findMany({
      include: {
        topics: { select: { id: true, weekNumber: true } },
      },
    });
    const topicLookup = new Map<string, string>();
    for (const c of courses) {
      for (const t of c.topics) {
        topicLookup.set(`${c.code.toUpperCase()}:${t.weekNumber}`, t.id);
      }
    }

    const validToInsert: {
      topicId: string;
      parsed: z.infer<typeof UploadedItemSchema>;
    }[] = [];

    for (const candidate of candidateRows) {
      const result = UploadedItemSchema.safeParse(candidate.raw);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            rowNumber: candidate.rowNumber,
            field: issue.path.join(".") || "row",
            message: issue.message,
          });
        }
        continue;
      }

      const topicId = topicLookup.get(
        `${result.data.courseCode.toUpperCase()}:${result.data.weekNumber}`,
      );
      if (!topicId) {
        errors.push({
          rowNumber: candidate.rowNumber,
          field: "courseCode/weekNumber",
          message: `No syllabus topic found for ${result.data.courseCode} week ${result.data.weekNumber}`,
        });
        continue;
      }

      validToInsert.push({ topicId, parsed: result.data });
    }

    if (errors.length > 0) {
      throw new ValidationError(`Question upload failed with ${errors.length} row error(s)`, {
        errors,
      });
    }

    const status = params.publishImmediately ? "APPROVED" : "DRAFT";
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.question.createMany({
        data: validToInsert.map(({ topicId, parsed }) => ({
          topicId,
          difficulty: parsed.difficulty,
          language: parsed.language,
          prompt: parsed.prompt,
          optionsJson: parsed.options as Prisma.InputJsonValue,
          correctOptionIndex: parsed.correctOptionIndex,
          explanation: parsed.explanation,
          explanationHi: parsed.explanationHi ?? null,
          explanationHinglish: parsed.explanationHinglish ?? null,
          status,
          source: "MANUAL",
          createdById: params.createdById,
          reviewedById: status === "APPROVED" ? params.createdById : null,
          reviewedAt: status === "APPROVED" ? now : null,
        })),
      });

      await tx.auditLog.create({
        data: {
          actorId: params.createdById,
          action: "QUESTION_BANK_UPLOADED",
          entityType: "Question",
          entityId: params.format,
          metadata: {
            format: params.format,
            insertedCount: validToInsert.length,
            status,
          },
        },
      });
    });

    return { insertedCount: validToInsert.length };
  }

  public async getReviewQueue() {
    const [draftQuestions, aiStats] = await Promise.all([
      this.prisma.question.findMany({
        where: { status: "DRAFT" },
        orderBy: { createdAt: "desc" },
        include: {
          topic: {
            select: {
              id: true,
              weekNumber: true,
              stationCode: true,
              title: true,
              course: { select: { id: true, code: true, title: true } },
            },
          },
        },
      }),
      this.prisma.question.findMany({
        where: {
          source: "AI",
          status: { in: ["APPROVED", "REJECTED"] },
        },
        select: {
          status: true,
          acceptedWithoutEdits: true,
        },
      }),
    ]);

    const totalReviewedAi = aiStats.length;
    const approvedWithoutEdits = aiStats.filter(
      (q) => q.status === "APPROVED" && q.acceptedWithoutEdits === true,
    ).length;
    const approvedWithEdits = aiStats.filter(
      (q) => q.status === "APPROVED" && q.acceptedWithoutEdits === false,
    ).length;
    const rejectedAi = aiStats.filter((q) => q.status === "REJECTED").length;
    const acceptanceWithoutEditsRate =
      totalReviewedAi > 0 ? Math.round((approvedWithoutEdits / totalReviewedAi) * 1000) / 10 : 0;

    return {
      draftQuestions,
      metrics: {
        totalReviewedAi,
        approvedWithoutEdits,
        approvedWithEdits,
        rejectedAi,
        acceptanceWithoutEditsRate,
      },
    };
  }

  public async reviewQuestion(
    questionId: string,
    input: z.infer<typeof ReviewQuestionRequestSchema>,
    reviewerId: string,
  ) {
    const existing = await this.prisma.question.findUnique({
      where: { id: questionId },
    });
    if (!existing) {
      throw new NotFoundError(`Question '${questionId}' not found`);
    }

    const nextOptions = input.options ?? (existing.optionsJson as string[]);
    const nextCorrectIndex = input.correctOptionIndex ?? existing.correctOptionIndex;
    if (nextCorrectIndex >= nextOptions.length) {
      throw new ValidationError("correctOptionIndex must be within options array bounds");
    }

    const nextPrompt = input.prompt ?? existing.prompt;
    const nextExplanation = input.explanation ?? existing.explanation;
    const nextHi = input.explanationHi ?? existing.explanationHi;
    const nextHinglish = input.explanationHinglish ?? existing.explanationHinglish;

    const wasEdited =
      nextPrompt !== existing.prompt ||
      nextCorrectIndex !== existing.correctOptionIndex ||
      nextExplanation !== existing.explanation ||
      JSON.stringify(nextOptions) !== JSON.stringify(existing.optionsJson);

    const nextStatus = input.action === "REJECT" ? "REJECTED" : "APPROVED";
    const acceptedWithoutEdits =
      existing.source === "AI" ? input.action === "APPROVE" && !wasEdited : null;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.question.update({
        where: { id: questionId },
        data: {
          prompt: nextPrompt,
          optionsJson: nextOptions as Prisma.InputJsonValue,
          correctOptionIndex: nextCorrectIndex,
          explanation: nextExplanation,
          explanationHi: nextHi,
          explanationHinglish: nextHinglish,
          status: nextStatus,
          acceptedWithoutEdits,
          rejectionReason: input.action === "REJECT" ? (input.rejectionReason ?? null) : null,
          reviewedById: reviewerId,
          reviewedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: reviewerId,
          action: `QUESTION_${input.action}`,
          entityType: "Question",
          entityId: questionId,
          ...(input.rejectionReason ? { reason: input.rejectionReason } : {}),
          metadata: {
            source: existing.source,
            acceptedWithoutEdits,
          },
        },
      });

      return updated;
    });
  }
}
