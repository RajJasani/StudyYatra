import { Prisma, type PrismaClient } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";
import type { Redis } from "ioredis";

export interface BufferedBattleSubmission {
  battleId: string;
  battleTeamId: string;
  userId: string;
  ruleKey: string;
  sourceType: string;
  sourceId: string;
  xpAwarded: number;
  createdAtIso: string;
}

export interface StreamEnvelope {
  streamId: string;
  payload: BufferedBattleSubmission;
}

export interface LiveTeamCounter {
  totalXp: number;
  submissionCount: number;
  participantCount: number;
}

export interface BattleStreamBackend {
  tryAcquireIdempotency(
    battleId: string,
    userId: string,
    sourceType: string,
    sourceId: string,
  ): Promise<boolean>;
  enqueueAndAccumulateLive(item: BufferedBattleSubmission): Promise<string>;
  readBatch(maxCount: number): Promise<StreamEnvelope[]>;
  acknowledge(streamIds: readonly string[]): Promise<void>;
  readLiveTeamCounters(
    battleId: string,
    teamIds: readonly string[],
  ): Promise<Map<string, LiveTeamCounter>>;
  pendingCount(): Promise<number>;
}

export class RedisBattleStreamBackend implements BattleStreamBackend {
  private static readonly STREAM_KEY = "sy:stream:battles:v1";
  private static readonly TTL_SECONDS = 60 * 60 * 24 * 7;

  constructor(private readonly redis: Redis) {}

  public async tryAcquireIdempotency(
    battleId: string,
    userId: string,
    sourceType: string,
    sourceId: string,
  ): Promise<boolean> {
    const key = `sy:battle:${battleId}:idem:${userId}:${sourceType}:${sourceId}`;
    const res = await this.redis.set(key, "1", "EX", RedisBattleStreamBackend.TTL_SECONDS, "NX");
    return res === "OK";
  }

  public async enqueueAndAccumulateLive(item: BufferedBattleSubmission): Promise<string> {
    const teamHashKey = `sy:battle:${item.battleId}:team:${item.battleTeamId}`;
    const ridersSetKey = `sy:battle:${item.battleId}:team:${item.battleTeamId}:riders`;

    const pipeline = this.redis.multi();
    pipeline.xadd(RedisBattleStreamBackend.STREAM_KEY, "*", "payload", JSON.stringify(item));
    pipeline.hincrby(teamHashKey, "totalXp", item.xpAwarded);
    pipeline.hincrby(teamHashKey, "submissionCount", 1);
    pipeline.expire(teamHashKey, RedisBattleStreamBackend.TTL_SECONDS);
    pipeline.sadd(ridersSetKey, item.userId);
    pipeline.expire(ridersSetKey, RedisBattleStreamBackend.TTL_SECONDS);

    const results = await pipeline.exec();
    const xaddEntry = results?.[0]?.[1];
    return typeof xaddEntry === "string" ? xaddEntry : "0-0";
  }

  public async readBatch(maxCount: number): Promise<StreamEnvelope[]> {
    const raw = (await this.redis.xrange(
      RedisBattleStreamBackend.STREAM_KEY,
      "-",
      "+",
      "COUNT",
      maxCount,
    )) as [string, string[]][];

    const out: StreamEnvelope[] = [];
    for (const [streamId, fields] of raw) {
      const idx = fields.indexOf("payload");
      const rawJson = idx >= 0 ? fields[idx + 1] : undefined;
      if (!rawJson) continue;
      try {
        out.push({
          streamId,
          payload: JSON.parse(rawJson) as BufferedBattleSubmission,
        });
      } catch {
        // Ignore malformed stream entry
      }
    }
    return out;
  }

  public async acknowledge(streamIds: readonly string[]): Promise<void> {
    if (streamIds.length === 0) return;
    await this.redis.xdel(RedisBattleStreamBackend.STREAM_KEY, ...streamIds);
  }

  public async readLiveTeamCounters(
    battleId: string,
    teamIds: readonly string[],
  ): Promise<Map<string, LiveTeamCounter>> {
    const map = new Map<string, LiveTeamCounter>();
    if (teamIds.length === 0) return map;

    const pipeline = this.redis.multi();
    for (const teamId of teamIds) {
      pipeline.hgetall(`sy:battle:${battleId}:team:${teamId}`);
      pipeline.scard(`sy:battle:${battleId}:team:${teamId}:riders`);
    }
    const results = await pipeline.exec();
    for (let i = 0; i < teamIds.length; i += 1) {
      const teamId = teamIds[i];
      if (!teamId) continue;
      const hashRes = results?.[i * 2]?.[1] as Record<string, string> | undefined;
      const scardRes = results?.[i * 2 + 1]?.[1];
      const totalXp = Number.parseInt(hashRes?.["totalXp"] ?? "0", 10) || 0;
      const submissionCount = Number.parseInt(hashRes?.["submissionCount"] ?? "0", 10) || 0;
      const participantCount = typeof scardRes === "number" ? scardRes : 0;
      if (submissionCount > 0 || participantCount > 0) {
        map.set(teamId, { totalXp, submissionCount, participantCount });
      }
    }
    return map;
  }

  public async pendingCount(): Promise<number> {
    return this.redis.xlen(RedisBattleStreamBackend.STREAM_KEY);
  }
}

export class MemoryBattleStreamBackend implements BattleStreamBackend {
  private readonly idempotencyKeys = new Set<string>();
  private readonly stream: StreamEnvelope[] = [];
  private readonly counters = new Map<
    string,
    { totalXp: number; submissionCount: number; riders: Set<string> }
  >();
  private seq = 0;

  public async tryAcquireIdempotency(
    battleId: string,
    userId: string,
    sourceType: string,
    sourceId: string,
  ): Promise<boolean> {
    const key = `${battleId}:${userId}:${sourceType}:${sourceId}`;
    if (this.idempotencyKeys.has(key)) {
      return false;
    }
    this.idempotencyKeys.add(key);
    return true;
  }

  public async enqueueAndAccumulateLive(item: BufferedBattleSubmission): Promise<string> {
    this.seq += 1;
    const streamId = `${Date.now()}-${this.seq}`;
    this.stream.push({ streamId, payload: item });

    const teamKey = `${item.battleId}:${item.battleTeamId}`;
    const counter = this.counters.get(teamKey) ?? {
      totalXp: 0,
      submissionCount: 0,
      riders: new Set<string>(),
    };
    counter.totalXp += item.xpAwarded;
    counter.submissionCount += 1;
    counter.riders.add(item.userId);
    this.counters.set(teamKey, counter);
    return streamId;
  }

  public async readBatch(maxCount: number): Promise<StreamEnvelope[]> {
    return this.stream.slice(0, maxCount);
  }

  public async acknowledge(streamIds: readonly string[]): Promise<void> {
    const idSet = new Set(streamIds);
    for (let i = this.stream.length - 1; i >= 0; i -= 1) {
      const entry = this.stream[i];
      if (entry && idSet.has(entry.streamId)) {
        this.stream.splice(i, 1);
      }
    }
  }

  public async readLiveTeamCounters(
    battleId: string,
    teamIds: readonly string[],
  ): Promise<Map<string, LiveTeamCounter>> {
    const map = new Map<string, LiveTeamCounter>();
    for (const teamId of teamIds) {
      const counter = this.counters.get(`${battleId}:${teamId}`);
      if (counter && (counter.submissionCount > 0 || counter.riders.size > 0)) {
        map.set(teamId, {
          totalXp: counter.totalXp,
          submissionCount: counter.submissionCount,
          participantCount: counter.riders.size,
        });
      }
    }
    return map;
  }

  public async pendingCount(): Promise<number> {
    return this.stream.length;
  }
}

export class BattleBatchIngestionWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private draining = false;
  public batchesCommitted = 0;
  public submissionsPersisted = 0;

  constructor(
    private readonly prisma: PrismaClient,
    public readonly backend: BattleStreamBackend,
    private readonly onBatchPersisted?: (battleIds: readonly string[]) => void,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  public start(pollIntervalMs = 150): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.flushOnce(50);
    }, pollIntervalMs);
  }

  public async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.flushAll(50);
  }

  public async flushAll(batchSize = 50): Promise<void> {
    while ((await this.backend.pendingCount()) > 0) {
      const count = await this.flushOnce(batchSize);
      if (count === 0) break;
    }
  }

  public async flushOnce(batchSize = 50): Promise<number> {
    if (this.draining) {
      return 0;
    }
    this.draining = true;

    try {
      const envelopes = await this.backend.readBatch(batchSize);
      if (envelopes.length === 0) {
        return 0;
      }

      const items = envelopes.map((e) => e.payload);
      const uniqueMap = new Map<string, BufferedBattleSubmission>();
      for (const item of items) {
        const k = `${item.battleId}:${item.userId}:${item.sourceType}:${item.sourceId}`;
        if (!uniqueMap.has(k)) {
          uniqueMap.set(k, item);
        }
      }
      const dedupedItems = Array.from(uniqueMap.values());
      const battleIds = Array.from(new Set(dedupedItems.map((i) => i.battleId)));

      await this.prisma.$transaction(async (tx) => {
        await tx.battleSubmission.createMany({
          data: dedupedItems.map((item) => ({
            battleId: item.battleId,
            battleTeamId: item.battleTeamId,
            userId: item.userId,
            sourceType: item.sourceType,
            sourceId: item.sourceId,
            xpAwarded: item.xpAwarded,
            createdAt: new Date(item.createdAtIso),
          })),
          skipDuplicates: true,
        });

        const positiveXpItems = dedupedItems.filter((item) => item.xpAwarded > 0);
        if (positiveXpItems.length > 0) {
          await tx.xpEvent.createMany({
            data: positiveXpItems.map((item) => ({
              userId: item.userId,
              ruleKey: item.ruleKey,
              sourceType: "BATTLE_SUBMISSION",
              sourceId: `${item.battleId}:${item.sourceId}`,
              amount: item.xpAwarded,
              status: "ACTIVE",
              createdAt: new Date(item.createdAtIso),
              metadata: {
                battleId: item.battleId,
                battleTeamId: item.battleTeamId,
              } as Prisma.InputJsonValue,
            })),
            skipDuplicates: true,
          });
        }

        // Recompute authoritative Postgres team totals from deduplicated BattleSubmission rows.
        for (const battleId of battleIds) {
          const teams = await tx.battleTeam.findMany({
            where: { battleId },
            select: { id: true },
          });
          const subs = await tx.battleSubmission.findMany({
            where: { battleId },
            select: { battleTeamId: true, userId: true, xpAwarded: true },
          });

          const agg = new Map<
            string,
            { totalXp: number; submissionCount: number; riders: Set<string> }
          >();
          for (const t of teams) {
            agg.set(t.id, { totalXp: 0, submissionCount: 0, riders: new Set<string>() });
          }
          for (const s of subs) {
            const bucket = agg.get(s.battleTeamId);
            if (!bucket) continue;
            bucket.totalXp += s.xpAwarded;
            bucket.submissionCount += 1;
            bucket.riders.add(s.userId);
          }

          for (const [teamId, stats] of agg.entries()) {
            await tx.battleTeam.update({
              where: { id: teamId },
              data: {
                totalXp: stats.totalXp,
                submissionCount: stats.submissionCount,
                participantCount: stats.riders.size,
              },
            });
          }
        }
      });

      await this.backend.acknowledge(envelopes.map((e) => e.streamId));
      this.batchesCommitted += 1;
      this.submissionsPersisted += dedupedItems.length;
      this.onBatchPersisted?.(battleIds);
      return envelopes.length;
    } catch (error: unknown) {
      this.logger?.error({ err: error }, "Failed to flush BattleSubmission batch");
      return 0;
    } finally {
      this.draining = false;
    }
  }
}
