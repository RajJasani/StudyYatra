import type { PrismaClient } from "@prisma/client";
import type { DependencyCheck } from "@studyyatra/shared";
import type { Redis } from "ioredis";

export interface ReadinessProbes {
  checkPostgres: () => Promise<DependencyCheck>;
  checkRedis: () => Promise<DependencyCheck>;
}

const PROBE_TIMEOUT_MS = 2000;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} health probe timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

async function runProbe(fn: () => Promise<void>, label: string): Promise<DependencyCheck> {
  const start = performance.now();
  try {
    await withTimeout(fn(), PROBE_TIMEOUT_MS, label);
    return {
      status: "up",
      latencyMs: Math.max(0, Math.round(performance.now() - start)),
    };
  } catch (error: unknown) {
    return {
      status: "down",
      latencyMs: Math.max(0, Math.round(performance.now() - start)),
      error: error instanceof Error ? error.message : `${label} probe failed`,
    };
  }
}

export function createReadinessProbes(prisma: PrismaClient, redis: Redis): ReadinessProbes {
  return {
    checkPostgres: () =>
      runProbe(async () => {
        await prisma.$queryRaw`SELECT 1`;
      }, "postgres"),
    checkRedis: () =>
      runProbe(async () => {
        const pong = await redis.ping();
        if (pong !== "PONG") {
          throw new Error(`Unexpected Redis PING response: ${pong}`);
        }
      }, "redis"),
  };
}
