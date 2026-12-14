"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  BadgeStickerCard,
  BadgeStickerSvg,
  BadgeUnlockModal,
  type StudentBadgeView,
} from "@/components/BadgeStickers";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

interface StreakSummary {
  currentStreak: number;
  longestStreak: number;
  lastQualifiedDateKey: string | null;
  bonusAwardedAtStreak: number;
  bonusClaimedThisCycle: boolean;
  streakCycleNumber: number;
  freezesAvailableThisMonth: number;
  freezesUsedThisMonth: number;
  frozenDatesThisMonth: string[];
  qualifiedToday: boolean;
  timezone: string;
}

interface StudentQuestView {
  id: string;
  code: string;
  title: string;
  description: string;
  ruleKey: string;
  targetCount: number;
  rewardXp: number;
  currentCount: number;
  completed: boolean;
  completedAt: string | null;
  course: { code: string; title: string };
  topic: { title: string; weekNumber: number } | null;
  badge: { code: string; name: string; iconKey: string } | null;
}

type CategoryFilter = "ALL" | "UNLOCKED" | "MILESTONE" | "STREAK" | "TOPIC_QUEST" | "IMPROVEMENT";

export default function BadgesAndStreaksPage(): JSX.Element {
  const [streak, setStreak] = useState<StreakSummary | null>(null);
  const [badges, setBadges] = useState<StudentBadgeView[]>([]);
  const [quests, setQuests] = useState<StudentQuestView[]>([]);
  const [filter, setFilter] = useState<CategoryFilter>("ALL");
  const [selectedBadge, setSelectedBadge] = useState<StudentBadgeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([
      apiFetch<{ streak: StreakSummary }>("/streaks/me"),
      apiFetch<{ badges: StudentBadgeView[]; quests: StudentQuestView[] }>("/badges/me"),
    ])
      .then(([streakRes, badgesRes]) => {
        if (cancelled) return;
        setStreak(streakRes.streak);
        setBadges(badgesRes.badges);
        setQuests(badgesRes.quests);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Sign in to view your Streak & Sticker Book.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredBadges = useMemo(() => {
    switch (filter) {
      case "UNLOCKED":
        return badges.filter((b) => b.unlocked);
      case "MILESTONE":
      case "STREAK":
      case "TOPIC_QUEST":
      case "IMPROVEMENT":
        return badges.filter((b) => b.category === filter);
      case "ALL":
      default:
        return badges;
    }
  }, [badges, filter]);

  const unlockedCount = badges.filter((b) => b.unlocked).length;
  const sevenDayProgress = streak ? Math.min(streak.currentStreak, 7) : 0;

  return (
    <StationScene stationBanner="Platform 4 • Train on Time & Luggage Stickers">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-sy-ink">
              Train on Time &amp; Sticker Book
            </h1>
            <p className="text-sm font-medium text-sy-ink/75">
              Every daily quiz, assignment, coding stop, or class keeps your locomotive punctual.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/notifications"
              className="sy-ticket-btn bg-sy-sky px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
            >
              Alerts &amp; Timezone
            </Link>
            <Link
              href="/"
              className="sy-ticket-btn bg-white px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
            >
              Back to Lobby
            </Link>
          </div>
        </div>

        {error ? (
          <TicketCard stationCode="AUTH" routeLabel="Boarding Required" tone="hibiscus">
            <p className="font-bold text-sy-ink">{error}</p>
            <Link
              href="/login"
              className="sy-ticket-btn mt-4 inline-flex bg-sy-mango px-4 py-2 font-display text-sm font-extrabold text-sy-ink"
            >
              Sign In
            </Link>
          </TicketCard>
        ) : null}

        {loading ? (
          <TicketCard stationCode="SYNC" routeLabel="Fetching Station Telemetry" tone="saffron">
            <p className="font-display text-sm font-bold text-sy-ink">
              Loading streak &amp; badges...
            </p>
          </TicketCard>
        ) : null}

        {streak ? (
          <div className="grid gap-4 md:grid-cols-2">
            <TicketCard
              stationCode="PUNCTUAL"
              routeLabel={`Train on Time • ${streak.timezone}`}
              tone="saffron"
            >
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="font-display text-xs font-extrabold uppercase tracking-wider text-sy-ink/70">
                    Current Streak
                  </p>
                  <p className="font-display text-4xl font-extrabold text-sy-ink">
                    {streak.currentStreak}{" "}
                    <span className="text-lg font-bold">
                      day{streak.currentStreak === 1 ? "" : "s"}
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display text-xs font-bold text-sy-ink/70">Personal Best</p>
                  <p className="font-display text-xl font-extrabold text-sy-teal">
                    {streak.longestStreak} days
                  </p>
                </div>
              </div>

              <div className="mt-4 rounded-xl border-2 border-sy-ink bg-sy-cream p-3">
                <div className="flex items-center justify-between text-xs font-extrabold text-sy-ink">
                  <span>7-Day Bonus (+50 km once per streak)</span>
                  <span>
                    {streak.bonusClaimedThisCycle ? "50 km Claimed!" : `${sevenDayProgress}/7 days`}
                  </span>
                </div>
                <div className="mt-2 h-3 overflow-hidden rounded-full border-2 border-sy-ink bg-white">
                  <div
                    className="h-full bg-sy-mango transition-all"
                    style={{ width: `${Math.round((sevenDayProgress / 7) * 100)}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-sy-ink/80">
                  {streak.qualifiedToday
                    ? "Today's stop is punched! Your train stays on schedule."
                    : "Complete a daily quiz, coding problem, assignment, or class attendance today."}
                </p>
              </div>
            </TicketCard>

            <TicketCard
              stationCode="CHAI-2X"
              routeLabel="Chai Break Freezes (2 per Month)"
              tone="teal"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-display text-xs font-extrabold uppercase tracking-wider text-sy-ink/70">
                    Available This Month
                  </p>
                  <p className="font-display text-4xl font-extrabold text-sy-ink">
                    {streak.freezesAvailableThisMonth}
                    <span className="text-lg font-bold text-sy-ink/70"> / 2 passes</span>
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-sy-ink/80">
                    Life happens! If you miss a day, a Chai Break automatically keeps your streak
                    safe without ever deducting XP.
                  </p>
                </div>
                <BadgeStickerSvg
                  iconKey="chai_break_saver"
                  unlocked={true}
                  name="Chai Break"
                  size={72}
                />
              </div>

              {streak.frozenDatesThisMonth.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {streak.frozenDatesThisMonth.map((d) => (
                    <span
                      key={d}
                      className="rounded-full border-2 border-sy-ink bg-sy-cream px-2.5 py-0.5 font-display text-xs font-extrabold text-sy-ink"
                    >
                      Chai Break: {d}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-4 font-display text-xs font-bold text-sy-ink/70">
                  No Chai Breaks used this month yet.
                </p>
              )}
            </TicketCard>
          </div>
        ) : null}

        {quests.length > 0 ? (
          <TicketCard stationCode="QUESTS" routeLabel="Active Route Quests" tone="sky">
            <div className="grid gap-3 md:grid-cols-2">
              {quests.map((quest) => {
                const pct = Math.min(
                  100,
                  Math.round((quest.currentCount / quest.targetCount) * 100),
                );
                return (
                  <div
                    key={quest.id}
                    className="rounded-2xl border-2 border-sy-ink bg-sy-cream p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-display text-[11px] font-extrabold uppercase tracking-wider text-sy-teal">
                          {quest.course.code}
                          {quest.topic
                            ? ` • Week ${quest.topic.weekNumber}: ${quest.topic.title}`
                            : ""}
                        </span>
                        <h3 className="mt-0.5 font-display text-base font-extrabold text-sy-ink">
                          {quest.title}
                        </h3>
                      </div>
                      <span className="rounded-full border-2 border-sy-ink bg-sy-mango px-2.5 py-0.5 font-display text-xs font-extrabold text-sy-ink">
                        +{quest.rewardXp} km
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-sy-ink/80">{quest.description}</p>
                    <div className="mt-3 flex items-center justify-between font-display text-xs font-extrabold text-sy-ink">
                      <span>
                        {quest.currentCount} / {quest.targetCount}
                      </span>
                      <span>{quest.completed ? "Quest Complete!" : `${pct}%`}</span>
                    </div>
                    <div className="mt-1 h-2.5 overflow-hidden rounded-full border-2 border-sy-ink bg-white">
                      <div
                        className={`h-full ${quest.completed ? "bg-sy-teal" : "bg-sy-saffron"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </TicketCard>
        ) : null}

        {badges.length > 0 ? (
          <TicketCard
            stationCode={`${unlockedCount}/${badges.length}`}
            routeLabel="Station Luggage Stickers"
            tone="mango"
          >
            <div className="mb-4 flex flex-wrap gap-2">
              {(
                [
                  ["ALL", `All (${badges.length})`],
                  ["UNLOCKED", `Unlocked (${unlockedCount})`],
                  ["MILESTONE", "Milestones"],
                  ["STREAK", "Streaks"],
                  ["TOPIC_QUEST", "Quests"],
                  ["IMPROVEMENT", "Personal Climb"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`sy-ticket-btn px-3 py-1.5 font-display text-xs font-extrabold ${
                    filter === key ? "bg-sy-ink text-sy-cream" : "bg-white text-sy-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {filteredBadges.map((badge, index) => (
                <BadgeStickerCard
                  key={badge.id}
                  badge={badge}
                  index={index}
                  onSelect={setSelectedBadge}
                />
              ))}
            </div>
          </TicketCard>
        ) : null}
      </div>

      <BadgeUnlockModal badge={selectedBadge} onClose={() => setSelectedBadge(null)} />
    </StationScene>
  );
}
