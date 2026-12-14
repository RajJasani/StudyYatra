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

export const QuestionLanguageSchema = z.enum(["en", "hi", "hinglish"]);
export type QuestionLanguage = z.infer<typeof QuestionLanguageSchema>;

export const QuestionStatusSchema = z.enum(["DRAFT", "APPROVED", "REJECTED"]);
export type QuestionStatus = z.infer<typeof QuestionStatusSchema>;

export const QuestionSourceSchema = z.enum(["MANUAL", "AI"]);
export type QuestionSource = z.infer<typeof QuestionSourceSchema>;

export const CreateManualQuestionSchema = z
  .object({
    topicId: z.string().min(1),
    difficulty: DifficultySchema.default("MEDIUM"),
    language: QuestionLanguageSchema.default("en"),
    prompt: z.string().trim().min(8, "Prompt must be at least 8 characters").max(2000),
    options: z.array(z.string().trim().min(1)).min(2).max(6),
    correctOptionIndex: z.number().int().nonnegative(),
    explanation: z.string().trim().min(5, "Explanation must be at least 5 characters").max(2000),
    explanationHi: z.string().trim().max(2000).optional(),
    explanationHinglish: z.string().trim().max(2000).optional(),
    publishImmediately: z.boolean().default(true),
  })
  .refine((data) => data.correctOptionIndex < data.options.length, {
    message: "correctOptionIndex must refer to an existing option",
    path: ["correctOptionIndex"],
  });

export const QuestionUploadRequestSchema = z.object({
  format: z.enum(["csv", "json"]),
  content: z.string().min(1),
  publishImmediately: z.boolean().default(true),
});

export const GenerateQuestionsRequestSchema = z.object({
  topicId: z.string().min(1),
  difficulty: DifficultySchema.default("MEDIUM"),
  language: QuestionLanguageSchema.default("en"),
  count: z.number().int().min(1).max(10).default(5),
});

export const ReviewQuestionRequestSchema = z
  .object({
    action: z.enum(["APPROVE", "EDIT_AND_APPROVE", "REJECT"]),
    prompt: z.string().trim().min(8).max(2000).optional(),
    options: z.array(z.string().trim().min(1)).min(2).max(6).optional(),
    correctOptionIndex: z.number().int().nonnegative().optional(),
    explanation: z.string().trim().min(5).max(2000).optional(),
    explanationHi: z.string().trim().max(2000).optional(),
    explanationHinglish: z.string().trim().max(2000).optional(),
    rejectionReason: z.string().trim().min(3).max(500).optional(),
  })
  .refine((data) => data.action !== "REJECT" || (data.rejectionReason?.trim().length ?? 0) >= 3, {
    message: "Rejection reason is required when rejecting a question",
    path: ["rejectionReason"],
  });

export const StartDailyQuizRequestSchema = z.object({
  courseId: z.string().min(1).optional(),
  weekNumber: z.number().int().min(1).max(12).optional(),
});

export const SubmitQuizAnswerRequestSchema = z.object({
  questionId: z.string().min(1),
  selectedIndex: z.number().int().nonnegative().max(5),
  responseTimeMs: z.number().int().min(0).max(3_600_000),
  copyPasteDetected: z.boolean().default(false),
});

export const PracticeRevisionRequestSchema = z.object({
  selectedIndex: z.number().int().nonnegative().max(5),
});

export const SanitizedQuizQuestionSchema = z.object({
  id: z.string(),
  index: z.number().int().nonnegative(),
  topicTitle: z.string(),
  stationCode: z.string(),
  difficulty: DifficultySchema,
  language: QuestionLanguageSchema,
  prompt: z.string(),
  options: z.array(z.string()),
});

export type SanitizedQuizQuestion = z.infer<typeof SanitizedQuizQuestionSchema>;

export const QUALIFYING_STREAK_RULE_KEYS = [
  "DAILY_QUIZ",
  "SUBMIT_ASSIGNMENT",
  "CODING_PROBLEM",
  "ATTEND_CLASS",
] as const;

export const BADGE_ICON_KEYS = [
  "first_km",
  "first_quiz",
  "quiz_5",
  "quiz_10",
  "quiz_25",
  "streak_3",
  "streak_7",
  "streak_14",
  "streak_30",
  "chai_break_saver",
  "coding_first",
  "coding_10",
  "coding_50",
  "peer_helper_1",
  "peer_helper_10",
  "homework_express",
  "attendance_regular",
  "club_passenger",
  "comeback_15",
  "comeback_25",
  "recursion_quest",
  "python_terminus",
  "dsa_terminus",
  "rajdhani_vip",
] as const;

export const BadgeIconKeySchema = z.enum(BADGE_ICON_KEYS);
export type BadgeIconKey = z.infer<typeof BadgeIconKeySchema>;

export const BadgeCategorySchema = z.enum(["MILESTONE", "TOPIC_QUEST", "IMPROVEMENT", "STREAK"]);
export type BadgeCategoryType = z.infer<typeof BadgeCategorySchema>;

export const BadgeCriteriaSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("RULE_COUNT"),
    ruleKey: z.string().min(2).max(64),
    minCount: z.number().int().min(1).max(10000),
  }),
  z.object({
    type: z.literal("STREAK_DAYS"),
    minDays: z.number().int().min(1).max(3650),
  }),
  z.object({
    type: z.literal("TOTAL_KM"),
    minKm: z.number().int().min(1).max(1_000_000),
  }),
  z.object({
    type: z.literal("FREEZE_USED"),
    minCount: z.number().int().min(1).max(1000),
  }),
  z.object({
    type: z.literal("TEST_IMPROVEMENT_PCT"),
    minDeltaPct: z.number().min(1).max(100),
  }),
  z.object({
    type: z.literal("QUEST_COMPLETION"),
    questCode: z.string().min(2).max(64).optional(),
  }),
]);

export type BadgeCriteria = z.infer<typeof BadgeCriteriaSchema>;

export const CreateBadgeRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_]+$/, "Code must be uppercase alphanumeric with underscores"),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(4).max(500),
  category: BadgeCategorySchema,
  iconKey: BadgeIconKeySchema.default("first_km"),
  criteria: BadgeCriteriaSchema,
});

export type CreateBadgeRequest = z.infer<typeof CreateBadgeRequestSchema>;

export const CreateQuestRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z0-9_]+$/, "Code must be uppercase alphanumeric with underscores"),
  courseId: z.string().min(1),
  topicId: z.string().min(1).optional(),
  ruleKey: z.string().trim().min(2).max(64).default("CODING_PROBLEM"),
  badgeId: z.string().min(1).optional(),
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().min(4).max(500),
  targetCount: z.number().int().min(1).max(500),
  rewardXp: z.number().int().min(0).max(500).default(50),
  active: z.boolean().default(true),
});

export type CreateQuestRequest = z.infer<typeof CreateQuestRequestSchema>;

export const UpdateNotificationPrefsSchema = z.object({
  timezone: z.string().trim().min(2).max(64).optional(),
  reminderHour: z.number().int().min(0).max(23).optional(),
  telegramChatId: z.string().trim().min(1).max(64).nullable().optional(),
});

export type UpdateNotificationPrefs = z.infer<typeof UpdateNotificationPrefsSchema>;

export const RAILWAY_ZONES = [
  {
    tier: 1,
    code: "SUBURBAN_LOCAL",
    name: "Local Passenger Zone",
    accent: "cream",
  },
  {
    tier: 2,
    code: "INTERCITY_SLEEPER",
    name: "Intercity Express Zone",
    accent: "sky",
  },
  {
    tier: 3,
    code: "MAIL_3AC",
    name: "Deccan Mail Zone",
    accent: "teal",
  },
  {
    tier: 4,
    code: "SHATABDI_2AC",
    name: "Shatabdi Corridor Zone",
    accent: "mango",
  },
  {
    tier: 5,
    code: "DURONTO_1AC",
    name: "Duronto Trunk Zone",
    accent: "saffron",
  },
  {
    tier: 6,
    code: "RAJDHANI_FLAGSHIP",
    name: "Rajdhani Flagship Zone",
    accent: "hibiscus",
  },
] as const;

export const MAX_RAILWAY_ZONE_TIER = 6;
export const MIN_RAILWAY_ZONE_TIER = 1;
export const LEAGUE_BRACKET_TARGET_SIZE = 20;
export const LEAGUE_PROMOTE_COUNT = 5;
export const LEAGUE_RELEGATE_COUNT = 3;

export const LeaderboardScopeSchema = z.enum([
  "league",
  "batch",
  "campus",
  "all_campus",
  "personal_best",
  "most_improved",
]);
export type LeaderboardScope = z.infer<typeof LeaderboardScopeSchema>;

export const LeaderboardWindowSchema = z.enum(["weekly", "monthly"]);
export type LeaderboardWindow = z.infer<typeof LeaderboardWindowSchema>;

export const LeaderboardExportFormatSchema = z.enum(["csv", "pdf"]);
export type LeaderboardExportFormat = z.infer<typeof LeaderboardExportFormatSchema>;

export const LeaderboardQuerySchema = z.object({
  scope: LeaderboardScopeSchema.default("league"),
  window: LeaderboardWindowSchema.default("weekly"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export interface LeaderboardEntryView {
  rank: number;
  subjectKey: string;
  displayName: string;
  avatarVariant: "generic-ticket" | "train-pass";
  isAnonymous: boolean;
  isCurrentUser: boolean;
  score: number;
  progressDeltaKm: number;
  zoneTier: number | null;
  zoneName: string | null;
  campusCode: string | null;
  trackLabel: "PROMOTION_ZONE" | "STEADY_CRUISE" | "CLIMBING_TRACK";
  movement: "PROMOTED" | "STAYED" | "RELEGATED" | null;
}

export interface PersonalBestBoardView {
  currentWeekKm: number;
  previousWeekKm: number;
  weeklyDeltaKm: number;
  currentMonthKm: number;
  bestWeekKm: number;
  bestMonthKm: number;
  bestSingleDayKm: number;
  longestStreakDays: number;
  currentStreakDays: number;
  lifetimeKm: number;
  optOutLeaderboard: boolean;
  encouragementNote: string;
}

export const BattleTypeSchema = z.enum(["SECTION_VS_SECTION", "CAMPUS_VS_CAMPUS"]);
export type BattleTypeValue = z.infer<typeof BattleTypeSchema>;

export const BattleProblemTypeSchema = z.enum(["QUIZ", "CODING"]);
export type BattleProblemType = z.infer<typeof BattleProblemTypeSchema>;

export const BattleProblemInputSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(2).max(160),
  difficulty: DifficultySchema.default("MEDIUM"),
  prompt: z.string().trim().max(1000).optional(),
  options: z.array(z.string().trim().min(1)).min(2).max(6).optional(),
  correctOptionIndex: z.number().int().min(0).max(5).optional(),
});

export type BattleProblemItem = z.infer<typeof BattleProblemInputSchema>;

export const CreateBattleRequestSchema = z.object({
  title: z.string().trim().min(3).max(140),
  battleType: BattleTypeSchema,
  problemType: BattleProblemTypeSchema.default("CODING"),
  ruleKey: z.string().trim().min(2).max(64).default("CODING_PROBLEM"),
  teamTargetIds: z.array(z.string().min(1)).min(2).max(8),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  problems: z.array(BattleProblemInputSchema).min(1).max(20),
});

export type CreateBattleRequest = z.infer<typeof CreateBattleRequestSchema>;

export const SubmitBattleActionSchema = z.object({
  problemId: z.string().trim().min(1).max(120),
  selectedOptionIndex: z.number().int().min(0).max(5).optional(),
  difficulty: DifficultySchema.optional(),
});

export type SubmitBattleActionRequest = z.infer<typeof SubmitBattleActionSchema>;

export interface BattleTeamScoreView {
  id: string;
  teamKey: string;
  teamName: string;
  sectionId: string | null;
  campusId: string | null;
  eligibleCount: number;
  participantCount: number;
  totalXp: number;
  submissionCount: number;
  perParticipantAvg: number;
  rank: number;
  isLeading: boolean;
}

export interface BattleMvpView {
  rank: number;
  subjectKey: string;
  displayName: string;
  avatarVariant: "generic-ticket" | "train-pass";
  isAnonymous: boolean;
  isCurrentUser: boolean;
  teamKey: string;
  teamName: string;
  xpContributed: number;
  submissionsCount: number;
}

export interface SanitizedBattleProblem {
  id: string;
  title: string;
  difficulty: Difficulty;
  prompt?: string;
  options?: string[];
}

export interface BattleScoreboardView {
  id: string;
  title: string;
  battleType: BattleTypeValue;
  status: "SCHEDULED" | "LIVE" | "COMPLETED";
  problemType: BattleProblemType;
  ruleKey: string;
  startsAt: string;
  endsAt: string;
  finalizedAt: string | null;
  normalizationFormulaExplanation: string;
  teams: BattleTeamScoreView[];
  mvps: BattleMvpView[];
  problems: SanitizedBattleProblem[];
  viewerTeamKey: string | null;
}

export const CodingPlatformSchema = z.enum(["LEETCODE", "CODEFORCES", "GITHUB"]);
export type CodingPlatformValue = z.infer<typeof CodingPlatformSchema>;

export const RequestCodingTokenSchema = z.object({
  platform: CodingPlatformSchema,
  handle: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-zA-Z0-9._-]+$/, "Handle may only contain letters, digits, ., _, -"),
});

export const VerifyCodingProfileSchema = z.object({
  platform: CodingPlatformSchema,
});

export const SubmitCodingSolveSchema = z.object({
  platform: CodingPlatformSchema,
  externalProblemId: z.string().trim().min(1).max(120),
  problemTitle: z.string().trim().min(2).max(180),
  difficulty: DifficultySchema,
  submissionUrl: z.string().url().max(500).optional(),
  codeSnippet: z.string().max(12_000).optional(),
  topicId: z.string().min(1).optional(),
});

export const SubmitCodeAnswerSchema = z.object({
  questionKey: z.string().trim().min(1).max(120),
  rawText: z.string().trim().min(5).max(12_000),
});

export const VoidXpEventSchema = z.object({
  voidReason: z.string().trim().min(3).max(400),
});

export const ResolveIntegrityFlagSchema = z.object({
  status: z.enum(["REVIEWED", "DISMISSED", "VOIDED"]),
  resolutionNote: z.string().trim().min(3).max(400),
});

export const FacultyNudgeRequestSchema = z.object({
  customMessage: z.string().trim().min(5).max(320).optional(),
});

export const AdminPreviewXpRuleSchema = z.object({
  amount: z.number().int().min(0).max(500),
  formula: z.string().trim().max(160).nullable(),
  dailyCap: z.number().int().min(1).max(100).nullable(),
  perSourceUnique: z.boolean(),
  enabled: z.boolean(),
});

export const AdminUpdateXpRuleSchema = AdminPreviewXpRuleSchema.extend({
  reason: z.string().trim().min(3, "Reason is required for audit trail").max(400),
});

export const AdminUpdateQuestSchema = z.object({
  title: z.string().trim().min(3).max(140).optional(),
  description: z.string().trim().min(5).max(500).optional(),
  targetCount: z.number().int().min(1).max(500).optional(),
  rewardXp: z.number().int().min(5).max(500).optional(),
  active: z.boolean().optional(),
  reason: z.string().trim().min(3).max(400),
});

export const AdminUpdateUserSchema = z.object({
  role: UserRoleSchema.optional(),
  campusId: z.string().min(1).nullable().optional(),
  sectionId: z.string().min(1).nullable().optional(),
  assignedSectionIds: z.array(z.string().min(1)).max(24).optional(),
  optOutLeaderboard: z.boolean().optional(),
  unlockAccount: z.boolean().optional(),
  verifyEmail: z.boolean().optional(),
  reason: z.string().trim().min(3, "Audit reason required").max(400),
});

export type TopicHeatStatus = "STRUGGLING" | "CAUTION" | "STEADY" | "SMOOTH" | "NO_DATA";

export interface FacultySectionSummary {
  id: string;
  code: string;
  name: string;
  campusCode: string;
  studentCount: number;
}

export interface FacultyDailyActivityPoint {
  dateKey: string;
  activeStudents: number;
  quizCompletions: number;
  totalXp: number;
}

export interface TopicStruggleStation {
  courseId: string;
  courseCode: string;
  routeName: string;
  routeColor: string;
  topicId: string;
  weekNumber: number;
  stationCode: string;
  title: string;
  totalAnswers: number;
  correctAnswers: number;
  accuracyPct: number | null;
  status: TopicHeatStatus;
}

export interface SilentStudentEntry {
  id: string;
  name: string;
  displayAlias: string;
  isAnonymous: boolean;
  sectionCode: string;
  campusCode: string;
  lastActiveAt: string | null;
  daysSilent: number;
  nudgedToday: boolean;
}

export interface FacultyVoidableXpEvent {
  id: string;
  userId: string;
  studentName: string;
  studentAlias: string;
  isAnonymous: boolean;
  sectionCode: string;
  ruleKey: string;
  sourceType: string;
  amount: number;
  createdAt: string;
}

export interface FacultyDashboardView {
  generatedAt: string;
  cacheHit: boolean;
  aggregationSource: "MATERIALIZED_VIEW" | "DIRECT_QUERY";
  selectedSectionId: string | null;
  sections: FacultySectionSummary[];
  metrics: {
    totalStudents: number;
    dailyActiveStudents: number;
    dailyActivePct: number;
    weeklyActiveStudents: number;
    weeklyActivePct: number;
    quizCompletionsToday: number;
    quizCompletions7d: number;
    quizCompletionRatePct: number;
    silentStudentsCount: number;
    pendingQuestionsCount: number;
    openFlagsCount: number;
  };
  dailyActivitySeries: FacultyDailyActivityPoint[];
  topicHeatmap: TopicStruggleStation[];
  silentStudents: SilentStudentEntry[];
  pendingQuestions: {
    id: string;
    prompt: string;
    difficulty: Difficulty;
    source: QuestionSource;
    stationCode: string;
    courseCode: string;
    createdAt: string;
  }[];
  flaggedItems: {
    id: string;
    flagType: string;
    severity: string;
    status: string;
    summary: string;
    similarityScore: number | null;
    zScore: number | null;
    createdAt: string;
    studentName: string | null;
    sectionCode: string | null;
  }[];
  recentXpEvents: FacultyVoidableXpEvent[];
}

export interface XpRuleHistoryItem {
  id: string;
  ruleKey: string;
  actorName: string;
  reason: string | null;
  metadata: unknown;
  createdAt: string;
}

export interface XpRulePreviewResult {
  ruleKey: string;
  valid: boolean;
  validationError: string | null;
  historicalWindowDays: number;
  affectedEventsCount: number;
  affectedStudentsCount: number;
  currentTotalXp: number;
  projectedTotalXp: number;
  deltaXp: number;
  deltaPct: number;
  scenarios: {
    label: string;
    currentXp: number;
    projectedXp: number;
    reason: string;
  }[];
}

export interface AdminSystemHealthView {
  checkedAt: string;
  uptimeSeconds: number;
  memoryRssMb: number;
  postgres: DependencyCheck;
  redis: DependencyCheck;
  lastMaterializedViewRefreshAt: string | null;
  counts: {
    totalUsers: number;
    students: number;
    faculty: number;
    xpEventsActive: number;
    xpEventsVoided: number;
    quizAttemptsCompleted: number;
    openIntegrityFlags: number;
    liveBattles: number;
    currentWeekLeagues: number;
  };
}
