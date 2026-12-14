import type { PrismaClient } from "@prisma/client";
import type { UpdateNotificationPrefs } from "@studyyatra/shared";
import type { FastifyBaseLogger } from "fastify";
import type { Redis } from "ioredis";
import type { Mailer } from "./mailer.js";

export type NotificationChannel = "IN_APP" | "EMAIL" | "TELEGRAM";

export interface NotificationRecord {
  id: string;
  userId: string;
  type: string;
  channel: string;
  localDateKey: string | null;
  title: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
}

export interface TelegramNotifier {
  sendMessage(chatId: string, text: string): Promise<{ sent: boolean; reason?: string }>;
}

export class TelegramBotAdapter implements TelegramNotifier {
  constructor(
    private readonly botToken: string | undefined,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  public async sendMessage(
    chatId: string,
    text: string,
  ): Promise<{ sent: boolean; reason?: string }> {
    const trimmedToken = this.botToken?.trim();
    if (!trimmedToken) {
      return { sent: false, reason: "TELEGRAM_BOT_TOKEN not configured" };
    }

    try {
      const response = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(trimmedToken)}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            disable_web_page_preview: true,
          }),
        },
      );

      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        this.logger?.warn(
          { status: response.status, bodyText: bodyText.slice(0, 200) },
          "Telegram Bot API returned non-2xx status",
        );
        return { sent: false, reason: `Telegram HTTP ${response.status}` };
      }

      return { sent: true };
    } catch (error: unknown) {
      this.logger?.warn({ err: error }, "Telegram Bot API request failed");
      return { sent: false, reason: "Telegram request failed" };
    }
  }
}

export interface NotificationThrottleStore {
  /** Returns true if the caller acquired the once-per-day slot, false if already sent today. */
  acquireDailySlot(key: string, ttlSeconds: number): Promise<boolean>;
}

export class RedisNotificationThrottleStore implements NotificationThrottleStore {
  constructor(private readonly redis: Redis) {}

  public async acquireDailySlot(key: string, ttlSeconds: number): Promise<boolean> {
    const result = await this.redis.set(key, "1", "EX", ttlSeconds, "NX");
    return result === "OK";
  }
}

export function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export interface DispatchNotificationInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  localDateKey?: string;
  sendEmail?: boolean;
  sendTelegram?: boolean;
}

export class NotificationService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly mailer: Mailer,
    private readonly telegram: TelegramNotifier,
    private readonly throttleStore: NotificationThrottleStore,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  public async dispatchNotification(input: DispatchNotificationInput): Promise<NotificationRecord> {
    const user = await this.prisma.user.findUnique({
      where: { id: input.userId },
      select: {
        id: true,
        email: true,
        name: true,
        displayAlias: true,
        telegramChatId: true,
      },
    });

    const record = await this.prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        channel: "IN_APP",
        ...(input.localDateKey !== undefined ? { localDateKey: input.localDateKey } : {}),
        title: input.title,
        body: input.body,
      },
    });

    if (user && input.sendEmail) {
      try {
        await this.mailer.sendNotificationEmail({
          to: user.email,
          name: user.displayAlias || user.name,
          subject: `[StudyYatra] ${input.title}`,
          text: `${input.title}\n\n${input.body}\n`,
          html: `<p><strong>${input.title}</strong></p><p>${input.body}</p>`,
        });
      } catch (error: unknown) {
        this.logger?.warn(
          { err: error, userId: input.userId },
          "Failed to send notification email",
        );
      }
    }

    if (user?.telegramChatId && input.sendTelegram !== false) {
      await this.telegram.sendMessage(user.telegramChatId, `${input.title}\n\n${input.body}`);
    }

    return record;
  }

  /**
   * Sends a gentle "your streak is about to end" nudge capped strictly at 1 per user per local day.
   * Uses supportive railway copy with zero shaming language.
   */
  public async sendStreakEndingNudge(params: {
    userId: string;
    localDateKey: string;
    currentStreak: number;
    freezesRemaining: number;
  }): Promise<{ sent: boolean; reason?: string; notification?: NotificationRecord }> {
    const slotKey = `sy:notif:nudge:${params.userId}:${params.localDateKey}`;
    const acquired = await this.throttleStore.acquireDailySlot(slotKey, 60 * 60 * 36);
    if (!acquired) {
      return { sent: false, reason: "DAILY_NUDGE_CAP_REACHED" };
    }

    const existing = await this.prisma.notification.findFirst({
      where: {
        userId: params.userId,
        type: "STREAK_NUDGE",
        localDateKey: params.localDateKey,
      },
      select: { id: true },
    });
    if (existing) {
      return { sent: false, reason: "DAILY_NUDGE_CAP_REACHED" };
    }

    const freezeNote =
      params.freezesRemaining > 0
        ? ` If today is packed, you still have ${params.freezesRemaining} Chai Break${params.freezesRemaining === 1 ? "" : "s"} ready to keep your route safe.`
        : " Whenever you're ready for a quick stop, even a short daily quiz keeps your train rolling.";

    const notification = await this.dispatchNotification({
      userId: params.userId,
      type: "STREAK_NUDGE",
      localDateKey: params.localDateKey,
      title: `Keep your ${params.currentStreak}-day Express moving`,
      body: `Friendly platform reminder: one quick learning stop today (quiz, assignment, coding practice, or class) keeps your ${params.currentStreak}-day train on time.${freezeNote}`,
      sendEmail: true,
      sendTelegram: true,
    });

    return { sent: true, notification };
  }

  public async sendDailyReminderIfDue(params: {
    userId: string;
    localDateKey: string;
    localHour: number;
    preferredHour: number;
  }): Promise<{ sent: boolean; reason?: string }> {
    if (params.localHour !== params.preferredHour) {
      return { sent: false, reason: "OUTSIDE_REMINDER_HOUR" };
    }

    const slotKey = `sy:notif:reminder:${params.userId}:${params.localDateKey}`;
    const acquired = await this.throttleStore.acquireDailySlot(slotKey, 60 * 60 * 36);
    if (!acquired) {
      return { sent: false, reason: "DAILY_REMINDER_ALREADY_SENT" };
    }

    await this.dispatchNotification({
      userId: params.userId,
      type: "DAILY_REMINDER",
      localDateKey: params.localDateKey,
      title: "Platform check-in: Today's station awaits",
      body: "Ready for 5 minutes on your StudyYatra route? Your daily quiz or a coding station will add fresh kilometres today.",
      sendEmail: false,
      sendTelegram: true,
    });

    return { sent: true };
  }

  public async listForUser(
    userId: string,
    limit = 30,
  ): Promise<{ notifications: NotificationRecord[]; unreadCount: number }> {
    const [notifications, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: Math.min(Math.max(limit, 1), 100),
      }),
      this.prisma.notification.count({
        where: { userId, readAt: null },
      }),
    ]);
    return { notifications, unreadCount };
  }

  public async markRead(
    userId: string,
    notificationId: string,
  ): Promise<NotificationRecord | null> {
    const existing = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });
    if (!existing || existing.userId !== userId) {
      return null;
    }
    if (existing.readAt) {
      return existing;
    }
    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: new Date() },
    });
  }

  public async markAllRead(userId: string): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return result.count;
  }

  public async getPreferences(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        timezone: true,
        reminderHour: true,
        telegramChatId: true,
      },
    });
  }

  public async updatePreferences(userId: string, prefs: UpdateNotificationPrefs) {
    if (prefs.timezone !== undefined && !isValidIanaTimezone(prefs.timezone)) {
      throw new Error(`Invalid IANA timezone: ${prefs.timezone}`);
    }

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(prefs.timezone !== undefined ? { timezone: prefs.timezone } : {}),
        ...(prefs.reminderHour !== undefined ? { reminderHour: prefs.reminderHour } : {}),
        ...(prefs.telegramChatId !== undefined ? { telegramChatId: prefs.telegramChatId } : {}),
      },
      select: {
        timezone: true,
        reminderHour: true,
        telegramChatId: true,
      },
    });
  }
}
