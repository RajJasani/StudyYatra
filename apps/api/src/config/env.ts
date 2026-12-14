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
