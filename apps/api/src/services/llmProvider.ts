import type { Difficulty, QuestionLanguage } from "@studyyatra/shared";
import { z } from "zod";
import type { AppEnv } from "../config/env.js";
import { ServiceUnavailableError } from "../lib/errors.js";

export const GeneratedQuestionDraftSchema = z
  .object({
    prompt: z.string().trim().min(8).max(2000),
    options: z.array(z.string().trim().min(1)).min(2).max(6),
    correctOptionIndex: z.number().int().nonnegative(),
    explanation: z.string().trim().min(5).max(2000),
    explanationHi: z.string().trim().max(2000).optional(),
    explanationHinglish: z.string().trim().max(2000).optional(),
  })
  .refine((q) => q.correctOptionIndex < q.options.length, {
    message: "correctOptionIndex out of bounds",
  });

export type GeneratedQuestionDraft = z.infer<typeof GeneratedQuestionDraftSchema>;

const GeneratedBatchSchema = z.object({
  questions: z.array(GeneratedQuestionDraftSchema).min(1),
});

export interface GenerateSyllabusQuestionsInput {
  courseTitle: string;
  topicTitle: string;
  weekNumber: number;
  syllabusDescription: string | null;
  difficulty: Difficulty;
  language: QuestionLanguage;
  count: number;
}

export interface LlmProvider {
  readonly providerName: string;
  generateSyllabusQuestions(
    input: GenerateSyllabusQuestionsInput,
  ): Promise<GeneratedQuestionDraft[]>;
}

function buildSyllabusPrompt(input: GenerateSyllabusQuestionsInput): string {
  return [
    `Generate ${input.count} multiple-choice questions strictly from this MSOT syllabus topic ONLY:`,
    `Course: ${input.courseTitle}`,
    `Week: ${input.weekNumber}`,
    `Topic: ${input.topicTitle}`,
    input.syllabusDescription ? `Scope: ${input.syllabusDescription}` : "",
    `Target Difficulty: ${input.difficulty}`,
    `Primary Language: ${input.language}`,
    `Return strict JSON matching: {"questions":[{"prompt":"...","options":["...","...","...","..."],"correctOptionIndex":0,"explanation":"English explanation","explanationHi":"Hindi explanation","explanationHinglish":"Hinglish explanation"}]}.`,
    `Do not include topics outside Week ${input.weekNumber} (${input.topicTitle}).`,
  ]
    .filter((line) => line.length > 0)
    .join("\n");
}

function parseLlmJsonOutput(rawText: string): GeneratedQuestionDraft[] {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "");
  const parsedJson: unknown = JSON.parse(cleaned);
  return GeneratedBatchSchema.parse(parsedJson).questions;
}

export class OpenAiCompatibleLlmProvider implements LlmProvider {
  public readonly providerName = "hosted-openai-compatible";

  constructor(
    private readonly apiUrl: string,
    private readonly apiKey: string,
    private readonly model: string,
  ) {}

  public async generateSyllabusQuestions(
    input: GenerateSyllabusQuestionsInput,
  ): Promise<GeneratedQuestionDraft[]> {
    const response = await fetch(this.apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.4,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are an MSOT engineering curriculum author. Output valid JSON only. Never include questions outside the specified syllabus topic.",
          },
          { role: "user", content: buildSyllabusPrompt(input) },
        ],
      }),
    });

    if (!response.ok) {
      throw new ServiceUnavailableError(`Hosted LLM provider failed with HTTP ${response.status}`);
    }

    const body = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = body.choices?.[0]?.message?.content;
    if (!content) {
      throw new ServiceUnavailableError("Hosted LLM returned empty content");
    }

    return parseLlmJsonOutput(content);
  }
}

export class OllamaLlmProvider implements LlmProvider {
  public readonly providerName = "ollama";

  constructor(
    private readonly baseUrl: string,
    private readonly model: string,
  ) {}

  public async generateSyllabusQuestions(
    input: GenerateSyllabusQuestionsInput,
  ): Promise<GeneratedQuestionDraft[]> {
    const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        format: "json",
        messages: [
          {
            role: "system",
            content:
              "You are an MSOT engineering curriculum author. Output valid JSON only. Never include questions outside the specified syllabus topic.",
          },
          { role: "user", content: buildSyllabusPrompt(input) },
        ],
      }),
    });

    if (!response.ok) {
      throw new ServiceUnavailableError(`Ollama provider failed with HTTP ${response.status}`);
    }

    const body = (await response.json()) as { message?: { content?: string } };
    const content = body.message?.content;
    if (!content) {
      throw new ServiceUnavailableError("Ollama provider returned empty content");
    }

    return parseLlmJsonOutput(content);
  }
}

export function createLlmProvider(env: AppEnv): LlmProvider {
  if (env.LLM_PROVIDER === "ollama") {
    return new OllamaLlmProvider(env.OLLAMA_BASE_URL, env.OLLAMA_MODEL);
  }

  if (!env.LLM_API_KEY || env.LLM_API_KEY.trim().length === 0) {
    throw new ServiceUnavailableError(
      "LLM_API_KEY must be configured when LLM_PROVIDER=hosted (or set LLM_PROVIDER=ollama).",
    );
  }

  return new OpenAiCompatibleLlmProvider(env.LLM_API_URL, env.LLM_API_KEY, env.LLM_MODEL);
}
