"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

interface NotificationItem {
  id: string;
  type: string;
  channel: string;
  localDateKey: string | null;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

interface NotificationPrefs {
  timezone: string;
  reminderHour: number;
  telegramChatId: string | null;
}

const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Dubai",
  "Europe/London",
  "America/New_York",
  "UTC",
];

export default function NotificationsPage(): JSX.Element {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [reminderHour, setReminderHour] = useState(20);
  const [telegramChatId, setTelegramChatId] = useState("");
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadFeed(): Promise<void> {
    const res = await apiFetch<{
      notifications: NotificationItem[];
      unreadCount: number;
      preferences: NotificationPrefs | null;
    }>("/notifications");
    setNotifications(res.notifications);
    setUnreadCount(res.unreadCount);
    if (res.preferences) {
      setTimezone(res.preferences.timezone);
      setReminderHour(res.preferences.reminderHour);
      setTelegramChatId(res.preferences.telegramChatId ?? "");
    }
  }

  useEffect(() => {
    void loadFeed().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Sign in to view notifications.");
    });
  }, []);

  async function handleSavePreferences(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    setError(null);
    try {
      await apiFetch<{ preferences: NotificationPrefs }>("/notifications/preferences", {
        method: "PUT",
        body: JSON.stringify({
          timezone,
          reminderHour,
          telegramChatId: telegramChatId.trim() ? telegramChatId.trim() : null,
        }),
      });
      setStatusMessage("Station dispatch settings saved.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save preferences.");
    } finally {
      setSaving(false);
    }
  }

  async function handleMarkRead(id: string): Promise<void> {
    await apiFetch(`/notifications/${id}/read`, { method: "POST" });
    await loadFeed();
  }

  async function handleMarkAllRead(): Promise<void> {
    await apiFetch("/notifications/read-all", { method: "POST" });
    await loadFeed();
  }

  return (
    <StationScene stationBanner="Station Telegraph • Alerts & Channel Settings">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-sy-ink">
              Platform Alerts &amp; Preferences
            </h1>
            <p className="text-sm font-medium text-sy-ink/75">
              Gentle daily check-ins (max 1 nudge/day, zero shaming) across in-app, email, and
              Telegram.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/badges"
              className="sy-ticket-btn bg-sy-mango px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
            >
              Streaks &amp; Badges
            </Link>
            <Link
              href="/"
              className="sy-ticket-btn bg-white px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
            >
              Back to Lobby
            </Link>
          </div>
        </div>

        <TicketCard stationCode="CHANNELS" routeLabel="Delivery & Timezone Settings" tone="sky">
          <form
            onSubmit={(e) => void handleSavePreferences(e)}
            className="grid gap-4 md:grid-cols-3"
          >
            <label className="block">
              <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                Campus / Student Timezone
              </span>
              <select
                value={COMMON_TIMEZONES.includes(timezone) ? timezone : "Asia/Kolkata"}
                onChange={(e) => setTimezone(e.target.value)}
                className="sy-input mt-1 bg-white"
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                Daily Reminder Hour (Local)
              </span>
              <select
                value={reminderHour}
                onChange={(e) => setReminderHour(Number(e.target.value))}
                className="sy-input mt-1 bg-white"
              >
                {Array.from({ length: 24 }, (_, hr) => (
                  <option key={hr} value={hr}>
                    {String(hr).padStart(2, "0")}:00
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                Telegram Chat ID (Optional)
              </span>
              <input
                type="text"
                value={telegramChatId}
                onChange={(e) => setTelegramChatId(e.target.value)}
                placeholder="e.g. 518293014"
                className="sy-input mt-1 bg-white"
              />
            </label>

            <div className="flex flex-wrap items-center gap-3 md:col-span-3">
              <button
                type="submit"
                disabled={saving}
                className="sy-ticket-btn bg-sy-teal px-5 py-2 font-display text-sm font-extrabold text-white"
              >
                {saving ? "Saving..." : "Save Dispatch Settings"}
              </button>
              {statusMessage ? (
                <span className="font-display text-xs font-extrabold text-sy-teal">
                  {statusMessage}
                </span>
              ) : null}
              {error ? (
                <span className="font-display text-xs font-extrabold text-sy-hibiscus">
                  {error}
                </span>
              ) : null}
            </div>
          </form>
        </TicketCard>

        <TicketCard
          stationCode={`${unreadCount} NEW`}
          routeLabel="Station Inbox"
          tone="saffron"
          stub={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="sy-ticket-btn bg-white px-4 py-1.5 font-display text-xs font-extrabold text-sy-ink"
              >
                Mark All Read
              </button>
            </div>
          }
        >
          {notifications.length === 0 ? (
            <p className="font-display text-sm font-bold text-sy-ink/75">
              All clear on the platform! Streak milestones, Chai Breaks, and new stickers will
              appear here.
            </p>
          ) : (
            <ul className="space-y-3">
              {notifications.map((item) => (
                <li
                  key={item.id}
                  className={`rounded-2xl border-2 border-sy-ink p-4 ${
                    item.readAt ? "bg-sy-cream/70" : "bg-white shadow-ticket"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="rounded-full border border-sy-ink bg-sy-mango px-2 py-0.5 font-display text-[10px] font-extrabold uppercase text-sy-ink">
                        {item.type.replaceAll("_", " ")}
                      </span>
                      <h3 className="mt-1.5 font-display text-base font-extrabold text-sy-ink">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-sm text-sy-ink/85">{item.body}</p>
                    </div>
                    {!item.readAt ? (
                      <button
                        type="button"
                        onClick={() => void handleMarkRead(item.id)}
                        className="sy-ticket-btn bg-sy-sky px-3 py-1 font-display text-xs font-extrabold text-sy-ink"
                      >
                        Mark Read
                      </button>
                    ) : (
                      <span className="font-display text-xs font-bold text-sy-ink/50">Read</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </TicketCard>
      </div>
    </StationScene>
  );
}
