import { z } from "zod";

export const ApiErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "CONFLICT",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_SERVER_ERROR",
]);

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string().min(1),
    requestId: z.string().min(1),
    details: z.unknown().optional(),
  }),
});

export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  timestamp: z.string(),
  uptimeSeconds: z.number().nonnegative(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const DependencyCheckSchema = z.object({
  status: z.enum(["up", "down"]),
  latencyMs: z.number().nonnegative(),
  error: z.string().optional(),
});

export type DependencyCheck = z.infer<typeof DependencyCheckSchema>;

export const ReadinessResponseSchema = z.object({
  status: z.enum(["ready", "not_ready"]),
  service: z.string(),
  timestamp: z.string(),
  checks: z.object({
    postgres: DependencyCheckSchema,
    redis: DependencyCheckSchema,
  }),
});

export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;

export const TicketClassSchema = z.enum(["General", "Sleeper", "3AC", "2AC", "1AC", "Rajdhani"]);

export type TicketClass = z.infer<typeof TicketClassSchema>;

export const TICKET_CLASS_ORDER: readonly TicketClass[] = [
  "General",
  "Sleeper",
  "3AC",
  "2AC",
  "1AC",
  "Rajdhani",
] as const;

export const XpActionTypeSchema = z.enum([
  "ATTEND_CLASS",
  "SUBMIT_ASSIGNMENT",
  "DAILY_QUIZ",
  "BIWEEKLY_TEST",
  "CODING_PROBLEM",
  "CLUB_DAY",
  "STREAK_BONUS",
  "HELP_PEER",
]);

export type XpActionType = z.infer<typeof XpActionTypeSchema>;
