import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { z } from "zod";

export const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_HOST: z.string().min(1).default("0.0.0.0"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z
    .string({ required_error: "DATABASE_URL is required" })
    .min(1, "DATABASE_URL cannot be empty")
    .refine(
      (val) => val.startsWith("postgresql://") || val.startsWith("postgres://"),
      "DATABASE_URL must start with postgresql:// or postgres://",
    ),
  REDIS_URL: z
    .string({ required_error: "REDIS_URL is required" })
    .min(1, "REDIS_URL cannot be empty")
    .refine(
      (val) => val.startsWith("redis://") || val.startsWith("rediss://"),
      "REDIS_URL must start with redis:// or rediss://",
    ),
  CORS_ORIGIN: z.string().min(1).default("http://localhost:3000"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  AUTH_SECRET: z
    .string({ required_error: "AUTH_SECRET is required" })
    .min(32, "AUTH_SECRET must be at least 32 characters"),
  INTERNAL_AUTH_SECRET: z
    .string({ required_error: "INTERNAL_AUTH_SECRET is required" })
    .min(32, "INTERNAL_AUTH_SECRET must be at least 32 characters"),
  ALLOWED_SIGNUP_DOMAINS: z.string().min(1).default("msot.studyyatra.in"),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  LOGIN_RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().positive().default(900),
  LOCKOUT_THRESHOLD: z.coerce.number().int().positive().default(5),
  LOCKOUT_BASE_SEC: z.coerce.number().int().positive().default(30),
  LOCKOUT_MAX_SEC: z.coerce.number().int().positive().default(900),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default("StudyYatra <no-reply@studyyatra.in>"),
  LLM_PROVIDER: z.enum(["hosted", "ollama"]).default("hosted"),
  LLM_API_URL: z.string().url().default("https://api.openai.com/v1/chat/completions"),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().min(1).default("gpt-4o-mini"),
  OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().min(1).default("llama3.1:8b"),
  CURRENT_SYLLABUS_WEEK: z.coerce.number().int().min(1).max(12).default(1),
  DEFAULT_TIMEZONE: z.string().min(1).default("Asia/Kolkata"),
  STREAK_REMINDER_DEFAULT_HOUR: z.coerce.number().int().min(0).max(23).default(20),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  LEVEL_CURVE_JSON: z.string().optional(),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export class EnvValidationError extends Error {
  public readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Environment configuration error:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "EnvValidationError";
    this.issues = issues;
  }
}

export function parseEnv(rawEnv: Record<string, string | undefined>): AppEnv {
  const result = EnvSchema.safeParse(rawEnv);

  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const key = issue.path.length > 0 ? issue.path.join(".") : "ENV";
      return `${key}: ${issue.message}`;
    });
    throw new EnvValidationError(issues);
  }

  return result.data;
}

export function loadEnvOrExit(): AppEnv {
  loadDotenv({ path: path.resolve(process.cwd(), "../../.env") });
  loadDotenv({ path: path.resolve(process.cwd(), ".env") });

  try {
    return parseEnv(process.env);
  } catch (error: unknown) {
    if (error instanceof EnvValidationError) {
      process.stderr.write(`\n[studyyatra-api] Boot aborted — ${error.message}\n\n`);
    } else {
      process.stderr.write(`\n[studyyatra-api] Boot aborted — unexpected env failure\n\n`);
    }
    process.exit(1);
  }
}
