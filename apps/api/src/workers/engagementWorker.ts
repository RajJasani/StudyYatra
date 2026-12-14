import { Queue, Worker, type Job } from "bullmq";
import type { FastifyBaseLogger } from "fastify";
import type { LeagueService } from "../services/leagueService.js";
import type { StreakService } from "../services/streakService.js";

export const ENGAGEMENT_QUEUE_NAME = "studyyatra-engagement";

export type EngagementJobType =
  "RECONCILE_STREAKS" | "DISPATCH_NUDGES_REMINDERS" | "WEEKLY_LEAGUE_ROLLOVER";

export interface EngagementJobData {
  type: EngagementJobType;
}

export async function processEngagementJob(
  streakService: StreakService,
  jobData: EngagementJobData,
  leagueService?: LeagueService,
): Promise<unknown> {
  if (jobData.type === "RECONCILE_STREAKS") {
    return streakService.reconcileStreaks();
  }
  if (jobData.type === "WEEKLY_LEAGUE_ROLLOVER" && leagueService) {
    return leagueService.runWeeklyLeagueRollover();
  }
  return streakService.sendScheduledRemindersAndNudges();
}

export interface EngagementSchedulerHandle {
  queue: Queue<EngagementJobData>;
  worker: Worker<EngagementJobData>;
  close(): Promise<void>;
}

export async function startEngagementWorkerAndSchedules(
  redisUrl: string,
  streakService: StreakService,
  logger?: FastifyBaseLogger,
  leagueService?: LeagueService,
): Promise<EngagementSchedulerHandle> {
  const queue = new Queue<EngagementJobData>(ENGAGEMENT_QUEUE_NAME, {
    connection: { url: redisUrl },
  });

  // 00:05 Asia/Kolkata (18:35 UTC): reconcile missed days, consume Chai Breaks, or reset streaks.
  await queue.upsertJobScheduler(
    "nightly-streak-reconcile",
    { pattern: "35 18 * * *" },
    {
      name: "nightly-streak-reconcile",
      data: { type: "RECONCILE_STREAKS" },
    },
  );

  // Monday 00:00 Asia/Kolkata (Sunday 18:30 UTC): weekly Railway Zone promotions & relegations.
  await queue.upsertJobScheduler(
    "weekly-league-rollover",
    { pattern: "30 18 * * 0" },
    {
      name: "weekly-league-rollover",
      data: { type: "WEEKLY_LEAGUE_ROLLOVER" },
    },
  );

  // Hourly at :15 past the hour: dispatch configured-hour reminders & once-per-day nudges.
  await queue.upsertJobScheduler(
    "hourly-reminders-nudges",
    { pattern: "15 * * * *" },
    {
      name: "hourly-reminders-nudges",
      data: { type: "DISPATCH_NUDGES_REMINDERS" },
    },
  );

  const worker = new Worker<EngagementJobData>(
    ENGAGEMENT_QUEUE_NAME,
    async (job: Job<EngagementJobData>) => {
      return processEngagementJob(streakService, job.data, leagueService);
    },
    {
      connection: { url: redisUrl },
      concurrency: 1,
    },
  );

  worker.on("failed", (job, error) => {
    logger?.error({ jobId: job?.id, err: error }, "Engagement background job failed");
  });

  return {
    queue,
    worker,
    close: async () => {
      await worker.close();
      await queue.close();
    },
  };
}
