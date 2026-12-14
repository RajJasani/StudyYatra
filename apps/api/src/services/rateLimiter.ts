import type { Redis } from "ioredis";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface LockoutState {
  locked: boolean;
  retryAfterSeconds: number;
  failedAttempts: number;
}

export interface RateLimitStore {
  consumeRateLimit(
    key: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<RateLimitResult>;
  getLockoutState(email: string): Promise<LockoutState>;
  recordFailedAttempt(
    email: string,
    threshold: number,
    baseLockSeconds: number,
    maxLockSeconds: number,
  ): Promise<LockoutState>;
  clearLockout(email: string): Promise<void>;
}

function failCountKey(email: string): string {
  return `studyyatra:auth-fail:${email.toLowerCase()}`;
}

function lockUntilKey(email: string): string {
  return `studyyatra:auth-lock:${email.toLowerCase()}`;
}

export class RedisRateLimitStore implements RateLimitStore {
  constructor(private readonly redis: Redis) {}

  public async consumeRateLimit(
    key: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const redisKey = `studyyatra:rl:${key}`;
    const current = await this.redis.incr(redisKey);
    if (current === 1) {
      await this.redis.expire(redisKey, windowSeconds);
    }
    const ttl = await this.redis.ttl(redisKey);
    const retryAfterSeconds = ttl > 0 ? ttl : windowSeconds;

    return {
      allowed: current <= maxRequests,
      remaining: Math.max(0, maxRequests - current),
      retryAfterSeconds,
    };
  }

  public async getLockoutState(email: string): Promise<LockoutState> {
    const [rawFail, rawLockUntil] = await Promise.all([
      this.redis.get(failCountKey(email)),
      this.redis.get(lockUntilKey(email)),
    ]);

    const failedAttempts = rawFail ? Number.parseInt(rawFail, 10) : 0;
    const lockedUntilMs = rawLockUntil ? Number.parseInt(rawLockUntil, 10) : 0;
    const nowMs = Date.now();

    if (lockedUntilMs > nowMs) {
      return {
        locked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000)),
        failedAttempts,
      };
    }

    return {
      locked: false,
      retryAfterSeconds: 0,
      failedAttempts,
    };
  }

  public async recordFailedAttempt(
    email: string,
    threshold: number,
    baseLockSeconds: number,
    maxLockSeconds: number,
  ): Promise<LockoutState> {
    const fKey = failCountKey(email);
    const lKey = lockUntilKey(email);
    const failedAttempts = await this.redis.incr(fKey);
    await this.redis.expire(fKey, maxLockSeconds * 2);

    if (failedAttempts < threshold) {
      return {
        locked: false,
        retryAfterSeconds: 0,
        failedAttempts,
      };
    }

    const exponent = Math.min(10, failedAttempts - threshold);
    const lockSeconds = Math.min(maxLockSeconds, baseLockSeconds * Math.pow(2, exponent));
    const lockedUntilMs = Date.now() + lockSeconds * 1000;
    await this.redis.set(lKey, String(lockedUntilMs), "EX", lockSeconds);

    return {
      locked: true,
      retryAfterSeconds: lockSeconds,
      failedAttempts,
    };
  }

  public async clearLockout(email: string): Promise<void> {
    await this.redis.del(failCountKey(email), lockUntilKey(email));
  }
}
