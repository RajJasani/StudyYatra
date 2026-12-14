import type { PrismaClient, UserRole } from "@prisma/client";
import type { AppEnv } from "../config/env.js";
import { generateOpaqueToken, sha256Hex } from "../lib/crypto.js";
import type { Mailer } from "../services/mailer.js";
import type { LockoutState, RateLimitResult, RateLimitStore } from "../services/rateLimiter.js";
import type { CreatedSession, SessionData, SessionStore } from "../services/sessionStore.js";

export const TEST_ENV: AppEnv = {
  NODE_ENV: "test",
  API_PORT: 4000,
  API_HOST: "127.0.0.1",
  LOG_LEVEL: "error",
  DATABASE_URL: "postgresql://studyyatra:secret@localhost:5432/studyyatra",
  REDIS_URL: "redis://localhost:6379",
  CORS_ORIGIN: "http://localhost:3000",
  APP_BASE_URL: "http://localhost:3000",
  AUTH_SECRET: "test_auth_secret_at_least_32_characters_long_123",
  INTERNAL_AUTH_SECRET: "test_internal_secret_at_least_32_characters_long_456",
  ALLOWED_SIGNUP_DOMAINS: "msot.studyyatra.in",
  LOGIN_RATE_LIMIT_MAX: 20,
  LOGIN_RATE_LIMIT_WINDOW_SEC: 900,
  LOCKOUT_THRESHOLD: 5,
  LOCKOUT_BASE_SEC: 30,
  LOCKOUT_MAX_SEC: 900,
  SMTP_PORT: 587,
  SMTP_FROM: "StudyYatra <no-reply@studyyatra.in>",
  LLM_PROVIDER: "hosted",
  LLM_API_URL: "https://api.openai.com/v1/chat/completions",
  LLM_MODEL: "gpt-4o-mini",
  OLLAMA_BASE_URL: "http://127.0.0.1:11434",
  OLLAMA_MODEL: "llama3.1:8b",
  CURRENT_SYLLABUS_WEEK: 1,
  DEFAULT_TIMEZONE: "Asia/Kolkata",
  STREAK_REMINDER_DEFAULT_HOUR: 20,
};

export class InMemorySessionStore implements SessionStore {
  public readonly sessions = new Map<string, SessionData>();
  private readonly userSessions = new Map<string, Set<string>>();

  public async createSession(userId: string, role: UserRole): Promise<CreatedSession> {
    const sessionId = generateOpaqueToken(24);
    const csrfToken = generateOpaqueToken(18);
    const now = new Date().toISOString();
    const data: SessionData = { userId, role, csrfToken, createdAt: now, rotatedAt: now };
    const hash = sha256Hex(sessionId);
    this.sessions.set(hash, data);
    const set = this.userSessions.get(userId) ?? new Set<string>();
    set.add(hash);
    this.userSessions.set(userId, set);
    return { sessionId, data, ttlSeconds: 60 * 60 * 24 * 7 };
  }

  public async getSession(sessionId: string): Promise<SessionData | null> {
    return this.sessions.get(sha256Hex(sessionId)) ?? null;
  }

  public async rotateSession(
    oldSessionId: string,
    userId: string,
    role: UserRole,
  ): Promise<CreatedSession> {
    await this.revokeSession(oldSessionId);
    return this.createSession(userId, role);
  }

  public async revokeSession(sessionId: string): Promise<void> {
    const hash = sha256Hex(sessionId);
    const existing = this.sessions.get(hash);
    if (existing) {
      this.userSessions.get(existing.userId)?.delete(hash);
    }
    this.sessions.delete(hash);
  }

  public async revokeAllUserSessions(userId: string): Promise<void> {
    const set = this.userSessions.get(userId);
    if (set) {
      for (const hash of set) {
        this.sessions.delete(hash);
      }
      this.userSessions.delete(userId);
    }
  }
}

export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly rlCounts = new Map<string, number>();
  private readonly failCounts = new Map<string, number>();
  private readonly lockUntilMs = new Map<string, number>();

  public async consumeRateLimit(
    key: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const next = (this.rlCounts.get(key) ?? 0) + 1;
    this.rlCounts.set(key, next);
    return {
      allowed: next <= maxRequests,
      remaining: Math.max(0, maxRequests - next),
      retryAfterSeconds: windowSeconds,
    };
  }

  public async getLockoutState(email: string): Promise<LockoutState> {
    const norm = email.toLowerCase();
    const until = this.lockUntilMs.get(norm) ?? 0;
    const failedAttempts = this.failCounts.get(norm) ?? 0;
    if (until > Date.now()) {
      return {
        locked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((until - Date.now()) / 1000)),
        failedAttempts,
      };
    }
    return { locked: false, retryAfterSeconds: 0, failedAttempts };
  }

  public async recordFailedAttempt(
    email: string,
    threshold: number,
    baseLockSeconds: number,
    maxLockSeconds: number,
  ): Promise<LockoutState> {
    const norm = email.toLowerCase();
    const failedAttempts = (this.failCounts.get(norm) ?? 0) + 1;
    this.failCounts.set(norm, failedAttempts);
    if (failedAttempts < threshold) {
      return { locked: false, retryAfterSeconds: 0, failedAttempts };
    }
    const lockSeconds = Math.min(
      maxLockSeconds,
      baseLockSeconds * Math.pow(2, failedAttempts - threshold),
    );
    this.lockUntilMs.set(norm, Date.now() + lockSeconds * 1000);
    return { locked: true, retryAfterSeconds: lockSeconds, failedAttempts };
  }

  public async clearLockout(email: string): Promise<void> {
    const norm = email.toLowerCase();
    this.failCounts.delete(norm);
    this.lockUntilMs.delete(norm);
  }
}

export class CapturingMailer implements Mailer {
  public readonly verificationTokens: { email: string; token: string }[] = [];
  public readonly resetTokens: { email: string; token: string }[] = [];
  public readonly notifications: { to: string; subject: string; text: string }[] = [];

  public async sendVerificationEmail(params: {
    to: string;
    name: string;
    verifyUrl: string;
    token: string;
  }): Promise<void> {
    this.verificationTokens.push({ email: params.to, token: params.token });
  }

  public async sendPasswordResetEmail(params: {
    to: string;
    name: string;
    resetUrl: string;
    token: string;
  }): Promise<void> {
    this.resetTokens.push({ email: params.to, token: params.token });
  }

  public async sendNotificationEmail(params: {
    to: string;
    name: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<void> {
    this.notifications.push({ to: params.to, subject: params.subject, text: params.text });
  }
}

export interface InMemoryUserRecord {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string | null;
  emailVerifiedAt: Date | null;
  googleSub: string | null;
  onboardingCompleted: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  campusId: string | null;
  sectionId: string | null;
  isAnonymous: boolean;
  displayAlias: string;
  lastActiveAt: Date | null;
}

export function createTestPrisma() {
  const campuses = [
    { id: "camp-blr", code: "MSOT-BLR", name: "MSOT Bengaluru", city: "Bengaluru" },
    { id: "camp-pun", code: "MSOT-PUN", name: "MSOT Pune", city: "Pune" },
  ];
  const sections = [
    {
      id: "sec-blr-a",
      campusId: "camp-blr",
      code: "SEC-A",
      name: "Bengaluru SEC-A",
      cohortYear: 2026,
    },
    {
      id: "sec-blr-b",
      campusId: "camp-blr",
      code: "SEC-B",
      name: "Bengaluru SEC-B",
      cohortYear: 2026,
    },
    { id: "sec-pun-a", campusId: "camp-pun", code: "SEC-A", name: "Pune SEC-A", cohortYear: 2026 },
  ];
  const users: InMemoryUserRecord[] = [];
  const facultySections: { facultyId: string; sectionId: string }[] = [];
  const allowlist: {
    id: string;
    email: string;
    domain: string;
    note: string | null;
    addedById: string | null;
    createdAt: Date;
  }[] = [];
  const authTokens: {
    id: string;
    userId: string;
    tokenHash: string;
    type: "EMAIL_VERIFY" | "PASSWORD_RESET";
    expiresAt: Date;
    usedAt: Date | null;
  }[] = [];

  const db = {
    campus: {
      findMany: async () =>
        campuses.map((c) => ({
          ...c,
          sections: sections
            .filter((s) => s.campusId === c.id)
            .map(({ id, code, name, cohortYear }) => ({ id, code, name, cohortYear })),
        })),
    },
    section: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: { campus?: unknown; users?: unknown };
      }) => {
        const sec = sections.find((s) => s.id === where.id);
        if (!sec) return null;
        if (!include) return sec;
        const campus = campuses.find((c) => c.id === sec.campusId) ?? null;
        const secUsers = users
          .filter((u) => u.sectionId === sec.id && u.role === "STUDENT")
          .map((u) => ({
            id: u.id,
            name: u.name,
            displayAlias: u.displayAlias,
            isAnonymous: u.isAnonymous,
            lastActiveAt: u.lastActiveAt,
          }));
        return { ...sec, campus, users: secUsers };
      },
    },
    user: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; email?: string };
        include?: { facultySections?: unknown };
      }) => {
        const found = where.id
          ? users.find((u) => u.id === where.id)
          : users.find((u) => u.email === where.email);
        if (!found) return null;
        if (!include?.facultySections) return found;
        return {
          ...found,
          facultySections: facultySections
            .filter((fs) => fs.facultyId === found.id)
            .map((fs) => ({ sectionId: fs.sectionId })),
        };
      },
      findFirst: async ({
        where,
      }: {
        where: { OR?: { googleSub?: string; email?: string }[] };
      }) => {
        const conds = where.OR ?? [];
        const found = users.find((u) =>
          conds.some(
            (c) =>
              (c.googleSub !== undefined && u.googleSub === c.googleSub) ||
              (c.email !== undefined && u.email === c.email),
          ),
        );
        if (!found) return null;
        return {
          ...found,
          facultySections: facultySections
            .filter((fs) => fs.facultyId === found.id)
            .map((fs) => ({ sectionId: fs.sectionId })),
        };
      },
      create: async ({
        data,
      }: {
        data: Partial<InMemoryUserRecord> & { email: string; name: string };
      }) => {
        const created: InMemoryUserRecord = {
          id: `usr-${users.length + 1}`,
          email: data.email,
          name: data.name,
          role: data.role ?? "STUDENT",
          passwordHash: data.passwordHash ?? null,
          emailVerifiedAt: data.emailVerifiedAt ?? null,
          googleSub: data.googleSub ?? null,
          onboardingCompleted: data.onboardingCompleted ?? false,
          failedLoginAttempts: 0,
          lockedUntil: null,
          campusId: data.campusId ?? null,
          sectionId: data.sectionId ?? null,
          isAnonymous: data.isAnonymous ?? false,
          displayAlias: data.displayAlias ?? data.name,
          lastActiveAt: data.lastActiveAt ?? null,
        };
        users.push(created);
        return {
          ...created,
          facultySections: [],
        };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<InMemoryUserRecord>;
      }) => {
        const idx = users.findIndex((u) => u.id === where.id);
        const existing = users[idx];
        if (!existing) throw new Error("User not found");
        const updated = { ...existing, ...data };
        users[idx] = updated;
        return {
          ...updated,
          facultySections: facultySections
            .filter((fs) => fs.facultyId === updated.id)
            .map((fs) => ({ sectionId: fs.sectionId })),
        };
      },
    },
    emailAllowlist: {
      findUnique: async ({ where }: { where: { email: string } }) =>
        allowlist.find((a) => a.email === where.email) ?? null,
      findMany: async () => [...allowlist],
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { email: string };
        create: { email: string; domain: string; note: string | null; addedById: string | null };
        update: { note: string | null; addedById: string | null };
      }) => {
        const idx = allowlist.findIndex((a) => a.email === where.email);
        if (idx >= 0 && allowlist[idx]) {
          allowlist[idx] = { ...allowlist[idx], ...update };
          return allowlist[idx];
        }
        const entry = {
          id: `al-${allowlist.length + 1}`,
          ...create,
          createdAt: new Date(),
        };
        allowlist.push(entry);
        return entry;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = allowlist.findIndex((a) => a.id === where.id);
        if (idx >= 0) allowlist.splice(idx, 1);
        return {};
      },
    },
    authToken: {
      create: async ({
        data,
      }: {
        data: {
          userId: string;
          tokenHash: string;
          type: "EMAIL_VERIFY" | "PASSWORD_RESET";
          expiresAt: Date;
        };
      }) => {
        const row = { id: `tok-${authTokens.length + 1}`, ...data, usedAt: null };
        authTokens.push(row);
        return row;
      },
      findUnique: async ({
        where,
        include,
      }: {
        where: { tokenHash: string };
        include?: { user?: unknown };
      }) => {
        const row = authTokens.find((t) => t.tokenHash === where.tokenHash);
        if (!row) return null;
        if (include?.user) {
          const user = users.find((u) => u.id === row.userId);
          return { ...row, user: { email: user?.email ?? "" } };
        }
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: { usedAt: Date } }) => {
        const idx = authTokens.findIndex((t) => t.id === where.id);
        if (idx >= 0 && authTokens[idx]) {
          authTokens[idx] = { ...authTokens[idx], ...data };
        }
        return authTokens[idx];
      },
    },
    auditLog: {
      create: async () => ({}),
    },
    streak: {
      findUnique: async () => null,
      findMany: async () => [],
      create: async ({
        data,
      }: {
        data: {
          userId: string;
          currentStreak: number;
          longestStreak: number;
          bonusAwardedAtStreak: number;
          streakCycleNumber: number;
        };
      }) => ({
        id: "st-default",
        lastQualifiedDate: null,
        updatedAt: new Date(),
        ...data,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "st-default",
        userId: "u",
        currentStreak: 1,
        longestStreak: 1,
        lastQualifiedDate: new Date(),
        bonusAwardedAtStreak: 0,
        streakCycleNumber: 1,
        updatedAt: new Date(),
        ...data,
      }),
    },
    freezeToken: {
      count: async () => 0,
      createMany: async () => ({ count: 0 }),
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    badge: {
      findMany: async () => [],
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "bg-default",
        createdAt: new Date(),
        ...data,
      }),
    },
    userBadge: {
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "ub-default",
        ...data,
      }),
    },
    quest: {
      findMany: async () => [],
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "q-default",
        createdAt: new Date(),
        ...data,
      }),
    },
    questProgress: {
      findMany: async () => [],
      upsert: async () => ({
        id: "qp-default",
        userId: "u",
        questId: "q-default",
        currentCount: 1,
        completed: false,
        completedAt: null,
        updatedAt: new Date(),
      }),
      updateMany: async () => ({ count: 0 }),
    },
    testResult: {
      findMany: async () => [],
    },
    notification: {
      findFirst: async () => null,
      findUnique: async () => null,
      findMany: async () => [],
      count: async () => 0,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "nt-default",
        localDateKey: null,
        readAt: null,
        createdAt: new Date(),
        ...data,
      }),
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => ({
        id: where.id,
        ...data,
      }),
      updateMany: async () => ({ count: 0 }),
    },
    xpEvent: {
      aggregate: async () => ({ _sum: { amount: 0 } }),
      groupBy: async () => [],
      findMany: async () => [],
    },
    league: {
      findMany: async () => [],
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "lg-default",
        processedAt: null,
        createdAt: new Date(),
        ...data,
      }),
      updateMany: async () => ({ count: 0 }),
    },
    leagueMembership: {
      findMany: async () => [],
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "lm-default",
        joinedAt: new Date(),
        rank: null,
        movement: null,
        ...data,
      }),
      createMany: async () => ({ count: 0 }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "lm-default",
        ...data,
      }),
    },
    battle: {
      findUnique: async () => null,
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "bt-default",
        createdAt: new Date(),
        ...data,
      }),
      updateMany: async () => ({ count: 0 }),
    },
    battleTeam: {
      findMany: async () => [],
      createMany: async () => ({ count: 0 }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "btm-default",
        ...data,
      }),
    },
    battleSubmission: {
      findMany: async () => [],
      createMany: async () => ({ count: 0 }),
    },
    codingProfile: {
      findUnique: async () => null,
      upsert: async ({ create }: { create: Record<string, unknown> }) => ({
        id: "cp-default",
        verifiedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...create,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "cp-default",
        ...data,
      }),
    },
    codingSubmission: {
      findUnique: async () => null,
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "cs-default",
        submittedAt: new Date(),
        ...data,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "cs-default",
        ...data,
      }),
    },
    codeAnswerSubmission: {
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "ca-default",
        createdAt: new Date(),
        ...data,
      }),
    },
    integrityFlag: {
      findFirst: async () => null,
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "if-default",
        status: "OPEN",
        createdAt: new Date(),
        ...data,
      }),
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => ({
        id: where.id,
        ...data,
      }),
    },
  };

  const prisma = {
    ...db,
    $transaction: async <T>(fn: (tx: typeof db) => Promise<T>): Promise<T> => fn(db),
  } as unknown as PrismaClient;

  return { prisma, users, facultySections, allowlist, campuses, sections };
}
