import type { UserRole } from "@studyyatra/shared";
import type { Redis } from "ioredis";
import { generateOpaqueToken, sha256Hex } from "../lib/crypto.js";

export interface SessionData {
  userId: string;
  role: UserRole;
  csrfToken: string;
  createdAt: string;
  rotatedAt: string;
}

export interface CreatedSession {
  sessionId: string;
  data: SessionData;
  ttlSeconds: number;
}

export interface SessionStore {
  createSession(userId: string, role: UserRole): Promise<CreatedSession>;
  getSession(sessionId: string): Promise<SessionData | null>;
  rotateSession(oldSessionId: string, userId: string, role: UserRole): Promise<CreatedSession>;
  revokeSession(sessionId: string): Promise<void>;
  revokeAllUserSessions(userId: string): Promise<void>;
}

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function sessionRedisKey(sessionId: string): string {
  return `studyyatra:sess:${sha256Hex(sessionId)}`;
}

function userSessionsSetKey(userId: string): string {
  return `studyyatra:user-sess:${userId}`;
}

export class RedisSessionStore implements SessionStore {
  constructor(private readonly redis: Redis) {}

  public async createSession(userId: string, role: UserRole): Promise<CreatedSession> {
    const sessionId = generateOpaqueToken(32);
    const csrfToken = generateOpaqueToken(24);
    const now = new Date().toISOString();
    const data: SessionData = {
      userId,
      role,
      csrfToken,
      createdAt: now,
      rotatedAt: now,
    };

    const sessKey = sessionRedisKey(sessionId);
    const setKey = userSessionsSetKey(userId);

    const pipeline = this.redis.pipeline();
    pipeline.set(sessKey, JSON.stringify(data), "EX", SESSION_TTL_SECONDS);
    pipeline.sadd(setKey, sessKey);
    pipeline.expire(setKey, SESSION_TTL_SECONDS);
    await pipeline.exec();

    return { sessionId, data, ttlSeconds: SESSION_TTL_SECONDS };
  }

  public async getSession(sessionId: string): Promise<SessionData | null> {
    const sessKey = sessionRedisKey(sessionId);
    const raw = await this.redis.get(sessKey);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as SessionData;
    // Sliding window renewal
    await this.redis.expire(sessKey, SESSION_TTL_SECONDS);
    return parsed;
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
    const sessKey = sessionRedisKey(sessionId);
    const raw = await this.redis.get(sessKey);
    if (raw) {
      const parsed = JSON.parse(raw) as SessionData;
      await this.redis.srem(userSessionsSetKey(parsed.userId), sessKey);
    }
    await this.redis.del(sessKey);
  }

  public async revokeAllUserSessions(userId: string): Promise<void> {
    const setKey = userSessionsSetKey(userId);
    const keys = await this.redis.smembers(setKey);
    if (keys.length > 0) {
      await this.redis.del(...keys);
    }
    await this.redis.del(setKey);
  }
}
