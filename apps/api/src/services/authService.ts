import type { PrismaClient, UserRole } from "@prisma/client";
import type { AuthUser } from "@studyyatra/shared";
import type { AppEnv } from "../config/env.js";
import { generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from "../lib/crypto.js";
import {
  AccountLockedError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  ValidationError,
} from "../lib/errors.js";
import type { Mailer } from "./mailer.js";
import type { RateLimitStore } from "./rateLimiter.js";
import type { CreatedSession, SessionStore } from "./sessionStore.js";

const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

export interface AuthenticatedContext {
  user: AuthUser;
  sessionId: string;
}

export function extractDomain(email: string): string {
  const parts = email.trim().toLowerCase().split("@");
  return parts[1] ?? "";
}

function parseAllowedDomains(raw: string): Set<string> {
  return new Set(
    raw
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter((d) => d.length > 0),
  );
}

function deriveDefaultAlias(name: string): string {
  const first = name.trim().split(/\s+/)[0] || "Traveller";
  return `${first} Express`;
}

export class AuthService {
  private readonly allowedDomains: Set<string>;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly sessions: SessionStore,
    private readonly rateLimiter: RateLimitStore,
    private readonly mailer: Mailer,
    private readonly env: AppEnv,
  ) {
    this.allowedDomains = parseAllowedDomains(env.ALLOWED_SIGNUP_DOMAINS);
  }

  public async isEmailPermitted(email: string): Promise<boolean> {
    const normalized = email.trim().toLowerCase();
    const domain = extractDomain(normalized);
    if (this.allowedDomains.has(domain)) {
      return true;
    }
    const allowlistRow = await this.prisma.emailAllowlist.findUnique({
      where: { email: normalized },
      select: { id: true },
    });
    return allowlistRow !== null;
  }

  public async loadAuthUser(userId: string): Promise<AuthUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        facultySections: {
          select: { sectionId: true },
        },
      },
    });
    if (!user) {
      return null;
    }
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      campusId: user.campusId,
      sectionId: user.sectionId,
      isAnonymous: user.isAnonymous,
      displayAlias: user.displayAlias,
      onboardingCompleted: user.onboardingCompleted,
      emailVerified: user.emailVerifiedAt !== null,
      assignedSectionIds: user.facultySections.map((fs) => fs.sectionId),
    };
  }

  public async signup(params: {
    email: string;
    password: string;
    name: string;
    clientIp: string;
  }): Promise<{ userId: string; email: string }> {
    const rl = await this.rateLimiter.consumeRateLimit(
      `signup:${params.clientIp}`,
      this.env.LOGIN_RATE_LIMIT_MAX,
      this.env.LOGIN_RATE_LIMIT_WINDOW_SEC,
    );
    if (!rl.allowed) {
      throw new RateLimitedError(rl.retryAfterSeconds);
    }

    const email = params.email.trim().toLowerCase();
    const permitted = await this.isEmailPermitted(email);
    if (!permitted) {
      throw new ForbiddenError(
        "Sign-up is restricted to approved MSOT email domains or allowlisted addresses.",
        "DOMAIN_NOT_ALLOWED",
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictError("An account with this email already exists.");
    }

    const passwordHash = await hashPassword(params.password);
    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + EMAIL_VERIFY_TTL_MS);

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          name: params.name.trim(),
          role: "STUDENT",
          passwordHash,
          emailVerifiedAt: null,
          onboardingCompleted: false,
          displayAlias: deriveDefaultAlias(params.name),
          isAnonymous: false,
        },
      });

      await tx.authToken.create({
        data: {
          userId: user.id,
          tokenHash,
          type: "EMAIL_VERIFY",
          expiresAt,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "USER_SIGNED_UP",
          entityType: "User",
          entityId: user.id,
          metadata: { method: "EMAIL_PASSWORD" },
        },
      });

      return user;
    });

    const verifyUrl = `${this.env.APP_BASE_URL}/login?verifyToken=${encodeURIComponent(rawToken)}`;
    await this.mailer.sendVerificationEmail({
      to: created.email,
      name: created.name,
      verifyUrl,
      token: rawToken,
    });

    return { userId: created.id, email: created.email };
  }

  public async verifyEmail(rawToken: string): Promise<void> {
    const tokenHash = sha256Hex(rawToken);
    const tokenRecord = await this.prisma.authToken.findUnique({
      where: { tokenHash },
    });

    if (
      !tokenRecord ||
      tokenRecord.type !== "EMAIL_VERIFY" ||
      tokenRecord.usedAt !== null ||
      tokenRecord.expiresAt.getTime() <= Date.now()
    ) {
      throw new ValidationError("Verification token is invalid or expired.");
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.authToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: new Date() },
      });

      await tx.user.update({
        where: { id: tokenRecord.userId },
        data: { emailVerifiedAt: new Date() },
      });
    });
  }

  public async resendVerification(emailRaw: string, clientIp: string): Promise<void> {
    const rl = await this.rateLimiter.consumeRateLimit(
      `resend:${clientIp}`,
      this.env.LOGIN_RATE_LIMIT_MAX,
      this.env.LOGIN_RATE_LIMIT_WINDOW_SEC,
    );
    if (!rl.allowed) {
      throw new RateLimitedError(rl.retryAfterSeconds);
    }

    const email = emailRaw.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, emailVerifiedAt: true },
    });

    if (!user || user.emailVerifiedAt !== null) {
      return;
    }

    const rawToken = generateOpaqueToken(32);
    await this.prisma.authToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(rawToken),
        type: "EMAIL_VERIFY",
        expiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS),
      },
    });

    const verifyUrl = `${this.env.APP_BASE_URL}/login?verifyToken=${encodeURIComponent(rawToken)}`;
    await this.mailer.sendVerificationEmail({
      to: user.email,
      name: user.name,
      verifyUrl,
      token: rawToken,
    });
  }

  public async loginWithPassword(params: {
    email: string;
    password: string;
    clientIp: string;
    existingSessionId?: string;
  }): Promise<{ user: AuthUser; session: CreatedSession }> {
    const email = params.email.trim().toLowerCase();

    const [ipRate, emailRate] = await Promise.all([
      this.rateLimiter.consumeRateLimit(
        `login:ip:${params.clientIp}`,
        this.env.LOGIN_RATE_LIMIT_MAX,
        this.env.LOGIN_RATE_LIMIT_WINDOW_SEC,
      ),
      this.rateLimiter.consumeRateLimit(
        `login:email:${email}`,
        this.env.LOGIN_RATE_LIMIT_MAX,
        this.env.LOGIN_RATE_LIMIT_WINDOW_SEC,
      ),
    ]);

    if (!ipRate.allowed || !emailRate.allowed) {
      const retry = Math.max(ipRate.retryAfterSeconds, emailRate.retryAfterSeconds);
      throw new RateLimitedError(retry);
    }

    const lockout = await this.rateLimiter.getLockoutState(email);
    if (lockout.locked) {
      throw new AccountLockedError(lockout.retryAfterSeconds);
    }

    const userRow = await this.prisma.user.findUnique({
      where: { email },
      include: {
        facultySections: { select: { sectionId: true } },
      },
    });

    if (!userRow || !userRow.passwordHash) {
      const state = await this.rateLimiter.recordFailedAttempt(
        email,
        this.env.LOCKOUT_THRESHOLD,
        this.env.LOCKOUT_BASE_SEC,
        this.env.LOCKOUT_MAX_SEC,
      );
      if (state.locked) {
        throw new AccountLockedError(state.retryAfterSeconds);
      }
      throw new ValidationError("Invalid email or password.");
    }

    if (userRow.lockedUntil && userRow.lockedUntil.getTime() > Date.now()) {
      const remainingSec = Math.max(
        1,
        Math.ceil((userRow.lockedUntil.getTime() - Date.now()) / 1000),
      );
      throw new AccountLockedError(remainingSec);
    }

    const validPassword = await verifyPassword(userRow.passwordHash, params.password);
    if (!validPassword) {
      const state = await this.rateLimiter.recordFailedAttempt(
        email,
        this.env.LOCKOUT_THRESHOLD,
        this.env.LOCKOUT_BASE_SEC,
        this.env.LOCKOUT_MAX_SEC,
      );
      await this.prisma.user.update({
        where: { id: userRow.id },
        data: {
          failedLoginAttempts: state.failedAttempts,
          lockedUntil: state.locked ? new Date(Date.now() + state.retryAfterSeconds * 1000) : null,
        },
      });
      if (state.locked) {
        throw new AccountLockedError(state.retryAfterSeconds);
      }
      throw new ValidationError("Invalid email or password.");
    }

    if (userRow.emailVerifiedAt === null) {
      throw new ForbiddenError(
        "Please verify your email address before signing in.",
        "EMAIL_NOT_VERIFIED",
      );
    }

    await this.rateLimiter.clearLockout(email);
    await this.prisma.user.update({
      where: { id: userRow.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastActiveAt: new Date(),
      },
    });

    const session = params.existingSessionId
      ? await this.sessions.rotateSession(params.existingSessionId, userRow.id, userRow.role)
      : await this.sessions.createSession(userRow.id, userRow.role);

    const authUser: AuthUser = {
      id: userRow.id,
      email: userRow.email,
      name: userRow.name,
      role: userRow.role,
      campusId: userRow.campusId,
      sectionId: userRow.sectionId,
      isAnonymous: userRow.isAnonymous,
      displayAlias: userRow.displayAlias,
      onboardingCompleted: userRow.onboardingCompleted,
      emailVerified: true,
      assignedSectionIds: userRow.facultySections.map((fs) => fs.sectionId),
    };

    return { user: authUser, session };
  }

  public async loginWithGoogleOAuth(params: {
    email: string;
    name: string;
    googleSub: string;
    existingSessionId?: string;
  }): Promise<{ user: AuthUser; session: CreatedSession }> {
    const email = params.email.trim().toLowerCase();
    const permitted = await this.isEmailPermitted(email);
    if (!permitted) {
      throw new ForbiddenError(
        "Google sign-in is restricted to approved MSOT email domains or allowlisted addresses.",
        "DOMAIN_NOT_ALLOWED",
      );
    }

    let userRow = await this.prisma.user.findFirst({
      where: {
        OR: [{ googleSub: params.googleSub }, { email }],
      },
      include: {
        facultySections: { select: { sectionId: true } },
      },
    });

    if (!userRow) {
      userRow = await this.prisma.user.create({
        data: {
          email,
          name: params.name.trim() || email,
          role: "STUDENT",
          googleSub: params.googleSub,
          emailVerifiedAt: new Date(),
          onboardingCompleted: false,
          displayAlias: deriveDefaultAlias(params.name),
          isAnonymous: false,
          lastActiveAt: new Date(),
        },
        include: {
          facultySections: { select: { sectionId: true } },
        },
      });
    } else {
      userRow = await this.prisma.user.update({
        where: { id: userRow.id },
        data: {
          googleSub: userRow.googleSub ?? params.googleSub,
          emailVerifiedAt: userRow.emailVerifiedAt ?? new Date(),
          lastActiveAt: new Date(),
        },
        include: {
          facultySections: { select: { sectionId: true } },
        },
      });
    }

    const session = params.existingSessionId
      ? await this.sessions.rotateSession(params.existingSessionId, userRow.id, userRow.role)
      : await this.sessions.createSession(userRow.id, userRow.role);

    return {
      user: {
        id: userRow.id,
        email: userRow.email,
        name: userRow.name,
        role: userRow.role,
        campusId: userRow.campusId,
        sectionId: userRow.sectionId,
        isAnonymous: userRow.isAnonymous,
        displayAlias: userRow.displayAlias,
        onboardingCompleted: userRow.onboardingCompleted,
        emailVerified: userRow.emailVerifiedAt !== null,
        assignedSectionIds: userRow.facultySections.map((fs) => fs.sectionId),
      },
      session,
    };
  }

  public async requestPasswordReset(emailRaw: string, clientIp: string): Promise<void> {
    const rl = await this.rateLimiter.consumeRateLimit(
      `forgot:${clientIp}`,
      this.env.LOGIN_RATE_LIMIT_MAX,
      this.env.LOGIN_RATE_LIMIT_WINDOW_SEC,
    );
    if (!rl.allowed) {
      throw new RateLimitedError(rl.retryAfterSeconds);
    }

    const email = emailRaw.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true },
    });

    if (!user) {
      return;
    }

    const rawToken = generateOpaqueToken(32);
    await this.prisma.authToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(rawToken),
        type: "PASSWORD_RESET",
        expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
      },
    });

    const resetUrl = `${this.env.APP_BASE_URL}/forgot-password?token=${encodeURIComponent(rawToken)}`;
    await this.mailer.sendPasswordResetEmail({
      to: user.email,
      name: user.name,
      resetUrl,
      token: rawToken,
    });
  }

  public async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    const tokenHash = sha256Hex(rawToken);
    const tokenRecord = await this.prisma.authToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { email: true } } },
    });

    if (
      !tokenRecord ||
      tokenRecord.type !== "PASSWORD_RESET" ||
      tokenRecord.usedAt !== null ||
      tokenRecord.expiresAt.getTime() <= Date.now()
    ) {
      throw new ValidationError("Password reset token is invalid or expired.");
    }

    const passwordHash = await hashPassword(newPassword);

    await this.prisma.$transaction(async (tx) => {
      await tx.authToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: new Date() },
      });

      await tx.user.update({
        where: { id: tokenRecord.userId },
        data: {
          passwordHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
          emailVerifiedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: tokenRecord.userId,
          action: "PASSWORD_RESET_COMPLETED",
          entityType: "User",
          entityId: tokenRecord.userId,
        },
      });
    });

    await this.rateLimiter.clearLockout(tokenRecord.user.email);
    await this.sessions.revokeAllUserSessions(tokenRecord.userId);
  }

  public async completeOnboarding(params: {
    userId: string;
    role: UserRole;
    sessionId: string;
    campusId: string;
    sectionId: string;
    displayAlias: string;
    isAnonymous: boolean;
  }): Promise<{ user: AuthUser; session: CreatedSession }> {
    const section = await this.prisma.section.findUnique({
      where: { id: params.sectionId },
      select: { id: true, campusId: true },
    });

    if (!section || section.campusId !== params.campusId) {
      throw new ValidationError("Selected section does not belong to the chosen campus.");
    }

    const updated = await this.prisma.user.update({
      where: { id: params.userId },
      data: {
        campusId: params.campusId,
        sectionId: params.sectionId,
        displayAlias: params.displayAlias.trim(),
        isAnonymous: params.isAnonymous,
        onboardingCompleted: true,
        lastActiveAt: new Date(),
      },
      include: {
        facultySections: { select: { sectionId: true } },
      },
    });

    const rotated = await this.sessions.rotateSession(params.sessionId, updated.id, params.role);

    return {
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        campusId: updated.campusId,
        sectionId: updated.sectionId,
        isAnonymous: updated.isAnonymous,
        displayAlias: updated.displayAlias,
        onboardingCompleted: updated.onboardingCompleted,
        emailVerified: updated.emailVerifiedAt !== null,
        assignedSectionIds: updated.facultySections.map((fs) => fs.sectionId),
      },
      session: rotated,
    };
  }

  public async listAllowlist() {
    return this.prisma.emailAllowlist.findMany({
      orderBy: { createdAt: "desc" },
    });
  }

  public async addToAllowlist(emailRaw: string, addedById: string, note?: string) {
    const email = emailRaw.trim().toLowerCase();
    const domain = extractDomain(email);

    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.emailAllowlist.upsert({
        where: { email },
        update: { note: note ?? null, addedById },
        create: { email, domain, note: note ?? null, addedById },
      });

      await tx.auditLog.create({
        data: {
          actorId: addedById,
          action: "ALLOWLIST_ADDED",
          entityType: "EmailAllowlist",
          entityId: entry.id,
          metadata: { email },
        },
      });

      return entry;
    });
  }

  public async removeFromAllowlist(emailRaw: string, removedById: string): Promise<void> {
    const email = emailRaw.trim().toLowerCase();
    const existing = await this.prisma.emailAllowlist.findUnique({
      where: { email },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundError(`Allowlist entry '${email}' not found`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.emailAllowlist.delete({ where: { id: existing.id } });
      await tx.auditLog.create({
        data: {
          actorId: removedById,
          action: "ALLOWLIST_REMOVED",
          entityType: "EmailAllowlist",
          entityId: existing.id,
          metadata: { email },
        },
      });
    });
  }
}
