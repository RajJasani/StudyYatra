import { z } from "zod";

export const ApiErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "CONFLICT",
  "RATE_LIMITED",
  "ACCOUNT_LOCKED",
  "EMAIL_NOT_VERIFIED",
  "DOMAIN_NOT_ALLOWED",
  "CSRF_INVALID",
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

export const LevelCurveEntrySchema = z.object({
  ticketClass: TicketClassSchema,
  minKm: z.number().int().nonnegative(),
});

export type LevelCurveEntry = z.infer<typeof LevelCurveEntrySchema>;

export const LevelCurveSchema = z
  .array(LevelCurveEntrySchema)
  .length(6)
  .refine(
    (entries) => {
      const classes = entries.map((e) => e.ticketClass);
      const hasAll = TICKET_CLASS_ORDER.every((tc, idx) => classes[idx] === tc);
      if (!hasAll || entries[0]?.minKm !== 0) {
        return false;
      }
      for (let i = 1; i < entries.length; i++) {
        const prev = entries[i - 1];
        const curr = entries[i];
        if (!prev || !curr || curr.minKm <= prev.minKm) {
          return false;
        }
      }
      return true;
    },
    {
      message:
        "Level curve must list all 6 ticket classes in order starting at minKm=0 with strictly increasing thresholds",
    },
  );

export type LevelCurve = z.infer<typeof LevelCurveSchema>;

export const DifficultySchema = z.enum(["EASY", "MEDIUM", "HARD"]);
export type Difficulty = z.infer<typeof DifficultySchema>;

export const XpEventStatusSchema = z.enum(["ACTIVE", "VOIDED"]);
export type XpEventStatus = z.infer<typeof XpEventStatusSchema>;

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

export const XpRuleConfigSchema = z.object({
  key: z.string().min(1).max(64),
  label: z.string().min(1).max(120),
  amount: z.number().int().nonnegative(),
  formula: z.string().max(160).nullable(),
  dailyCap: z.number().int().positive().nullable(),
  perSourceUnique: z.boolean(),
  enabled: z.boolean(),
});

export type XpRuleConfig = z.infer<typeof XpRuleConfigSchema>;

export const UserRoleSchema = z.enum(["STUDENT", "FACULTY", "ADMIN"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const AuthUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  role: UserRoleSchema,
  campusId: z.string().nullable(),
  sectionId: z.string().nullable(),
  isAnonymous: z.boolean(),
  displayAlias: z.string(),
  onboardingCompleted: z.boolean(),
  emailVerified: z.boolean(),
  assignedSectionIds: z.array(z.string()),
});

export type AuthUser = z.infer<typeof AuthUserSchema>;

export const SignupRequestSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
});

export const LoginRequestSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1, "Password is required").max(128),
});

export const VerifyEmailRequestSchema = z.object({
  token: z.string().min(16),
});

export const ResendVerificationRequestSchema = z.object({
  email: z.string().trim().email().max(160),
});

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().trim().email().max(160),
});

export const ResetPasswordRequestSchema = z.object({
  token: z.string().min(16),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export const OnboardingRequestSchema = z.object({
  campusId: z.string().min(1),
  sectionId: z.string().min(1),
  displayAlias: z.string().trim().min(2).max(80),
  isAnonymous: z.boolean(),
  tourCompleted: z.literal(true),
});

export const AllowlistAddRequestSchema = z.object({
  email: z.string().trim().email().max(160),
  note: z.string().trim().max(200).optional(),
});
