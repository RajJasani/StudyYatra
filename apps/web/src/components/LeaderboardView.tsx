"use client";

import type {
  LeaderboardEntryView,
  LeaderboardScope,
  LeaderboardWindow,
  PersonalBestBoardView,
} from "@studyyatra/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

export interface LeaderboardPayload {
  scope: LeaderboardScope;
  window: LeaderboardWindow;
  periodKey: string;
  resetLabel: string;
  leagueInfo: {
    id: string;
    tier: number;
    zoneName: string;
    bracketNumber: number;
    memberCount: number;
  } | null;
  entries: LeaderboardEntryView[];
  viewerSummary: {
    optOutLeaderboard: boolean;
    isAnonymous: boolean;
    rank: number | null;
    score: number;
    progressDeltaKm: number;
    climbingNote: string;
  } | null;
  personalBest: PersonalBestBoardView | null;
}

const SCOPE_TABS: { key: LeaderboardScope; label: string }[] = [
  { key: "league", label: "My Zone (~20)" },
  { key: "batch", label: "My Batch" },
  { key: "campus", label: "My Campus" },
  { key: "all_campus", label: "All-Campus" },
  { key: "most_improved", label: "Most Improved" },
  { key: "personal_best", label: "Personal Bests" },
];

function PassengerAvatar({
  variant,
  isCurrentUser,
}: {
  variant: "generic-ticket" | "train-pass";
  isCurrentUser: boolean;
}): JSX.Element {
  return (
    <span
      className={`inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-sy-ink ${
        variant === "generic-ticket" ? "bg-sy-sky" : isCurrentUser ? "bg-sy-mango" : "bg-sy-cream"
      }`}
      title={variant === "generic-ticket" ? "Generic Passenger Alias" : "Rail Pass Holder"}
      aria-hidden="true"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
        {variant === "generic-ticket" ? (
          <>
            <rect
              x="3"
              y="6"
              width="18"
              height="12"
              rx="2.5"
              fill="#FFF6E5"
              stroke="#1D2B53"
              strokeWidth="2"
            />
            <line
              x1="9"
              y1="6"
              x2="9"
              y2="18"
              stroke="#1D2B53"
              strokeWidth="1.8"
              strokeDasharray="2 2"
            />
            <line x1="12" y1="11" x2="18" y2="11" stroke="#1D2B53" strokeWidth="2" />
          </>
        ) : (
          <>
            <circle cx="12" cy="9" r="3.5" fill="#FF9F1C" stroke="#1D2B53" strokeWidth="2" />
            <path
              d="M5 19c1.5-3.5 12.5-3.5 14 0"
              stroke="#1D2B53"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
    </span>
  );
}

export function LeaderboardView(): JSX.Element {
  const [scope, setScope] = useState<LeaderboardScope>("league");
  const [win, setWin] = useState<LeaderboardWindow>("weekly");
  const [data, setData] = useState<LeaderboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<"socket" | "polling">("polling");
  const [updatingPrivacy, setUpdatingPrivacy] = useState(false);

  const fetchBoard = useCallback(async () => {
    try {
      const effectiveWin = scope === "league" ? "weekly" : win;
      const res = await apiFetch<LeaderboardPayload>(
        `/leaderboards?scope=${scope}&window=${effectiveWin}&limit=50`,
      );
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Sign in to view leaderboards.");
    } finally {
      setLoading(false);
    }
  }, [scope, win]);

  useEffect(() => {
    setLoading(true);
    void fetchBoard();
  }, [fetchBoard]);

  useEffect(() => {
    const socketOrigin =
      process.env["NEXT_PUBLIC_SOCKET_URL"] &&
      process.env["NEXT_PUBLIC_SOCKET_URL"].trim().length > 0
        ? process.env["NEXT_PUBLIC_SOCKET_URL"]
        : undefined;

    let socket: Socket | null = null;
    try {
      socket = io(socketOrigin, {
        path: "/socket.io/",
        withCredentials: true,
        transports: ["websocket", "polling"],
        reconnectionAttempts: 3,
      });

      socket.on("connect", () => {
        setLiveStatus("socket");
        socket?.emit("join:leaderboard", {
          scope,
          window: scope === "league" ? "weekly" : win,
          leagueId: data?.leagueInfo?.id,
        });
      });

      socket.on("leaderboard:update", () => {
        void fetchBoard();
      });

      socket.on("connect_error", () => {
        setLiveStatus("polling");
      });

      socket.on("disconnect", () => {
        setLiveStatus("polling");
      });
    } catch {
      setLiveStatus("polling");
    }

    const pollInterval = setInterval(() => {
      if (liveStatus === "polling") {
        void fetchBoard();
      }
    }, 10_000);

    return () => {
      clearInterval(pollInterval);
      socket?.disconnect();
    };
  }, [scope, win, data?.leagueInfo?.id, liveStatus, fetchBoard]);

  async function togglePrivacy(patch: {
    isAnonymous?: boolean;
    optOutLeaderboard?: boolean;
  }): Promise<void> {
    setUpdatingPrivacy(true);
    try {
      await apiFetch("/leaderboards/privacy", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      await fetchBoard();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update privacy settings.");
    } finally {
      setUpdatingPrivacy(false);
    }
  }

  const effectiveWin = scope === "league" ? "weekly" : win;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-sy-ink">
            Railway Zones &amp; Route Boards
          </h1>
          <p className="text-sm font-medium text-sy-ink/75">
            Fair ~20-student brackets grouped by ticket level, plus Most Improved &amp; Personal
            Bests.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border-2 border-sy-ink px-3 py-1 font-display text-xs font-extrabold ${
              liveStatus === "socket" ? "bg-sy-teal text-white" : "bg-sy-mango text-sy-ink"
            }`}
          >
            {liveStatus === "socket" ? "Live Signal (500ms batch)" : "Station Polling Fallback"}
          </span>
          <Link
            href="/badges"
            className="sy-ticket-btn bg-sy-sky px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
          >
            Streaks &amp; Badges
          </Link>
          <Link
            href="/"
            className="sy-ticket-btn bg-white px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
          >
            Back to Lobby
          </Link>
        </div>
      </div>

      {error ? (
        <TicketCard stationCode="AUTH" routeLabel="Boarding Required" tone="hibiscus">
          <p className="font-bold text-sy-ink">{error}</p>
        </TicketCard>
      ) : null}

      {data?.viewerSummary ? (
        <TicketCard
          stationCode={
            data.leagueInfo ? `ZONE-${data.leagueInfo.tier}` : scope.toUpperCase().slice(0, 8)
          }
          routeLabel={
            data.leagueInfo
              ? `${data.leagueInfo.zoneName} • Bracket #${data.leagueInfo.bracketNumber} (${data.leagueInfo.memberCount} riders)`
              : data.resetLabel
          }
          tone="saffron"
          stub={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={updatingPrivacy}
                  onClick={() =>
                    void togglePrivacy({ isAnonymous: !data.viewerSummary?.isAnonymous })
                  }
                  className={`sy-ticket-btn px-3 py-1.5 font-display text-xs font-extrabold ${
                    data.viewerSummary.isAnonymous
                      ? "bg-sy-ink text-sy-cream"
                      : "bg-white text-sy-ink"
                  }`}
                >
                  {data.viewerSummary.isAnonymous ? "Anonymous Alias: ON" : "Anonymous Alias: OFF"}
                </button>
                <button
                  type="button"
                  disabled={updatingPrivacy}
                  onClick={() =>
                    void togglePrivacy({
                      optOutLeaderboard: !data.viewerSummary?.optOutLeaderboard,
                    })
                  }
                  className={`sy-ticket-btn px-3 py-1.5 font-display text-xs font-extrabold ${
                    data.viewerSummary.optOutLeaderboard
                      ? "bg-sy-hibiscus text-white"
                      : "bg-white text-sy-ink"
                  }`}
                >
                  {data.viewerSummary.optOutLeaderboard
                    ? "Public Boards: OPTED OUT"
                    : "Public Boards: JOINED"}
                </button>
              </div>
              {scope !== "personal_best" ? (
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/sy/leaderboards/export?scope=${scope}&window=${effectiveWin}&format=csv`}
                    className="sy-ticket-btn bg-sy-mango px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                  >
                    Export CSV
                  </a>
                  <a
                    href={`/api/sy/leaderboards/export?scope=${scope}&window=${effectiveWin}&format=pdf`}
                    className="sy-ticket-btn bg-sy-teal px-3 py-1.5 font-display text-xs font-extrabold text-white"
                  >
                    Export PDF
                  </a>
                </div>
              ) : null}
            </div>
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-display text-sm font-extrabold text-sy-ink">
                {data.viewerSummary.climbingNote}
              </p>
              <p className="mt-1 text-xs font-bold text-sy-ink/70">{data.resetLabel}</p>
            </div>
            <div className="text-right tabular-nums">
              <span className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
                Your Progress
              </span>
              <p className="font-display text-2xl font-extrabold text-sy-ink">
                +{data.viewerSummary.progressDeltaKm} km{" "}
                {data.viewerSummary.rank ? `• #${data.viewerSummary.rank}` : ""}
              </p>
            </div>
          </div>
        </TicketCard>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {SCOPE_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setScope(tab.key)}
              className={`sy-ticket-btn px-3 py-1.5 font-display text-xs font-extrabold ${
                scope === tab.key ? "bg-sy-ink text-sy-cream" : "bg-white text-sy-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {scope !== "league" && scope !== "personal_best" ? (
          <div className="flex gap-2">
            {(["weekly", "monthly"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWin(w)}
                className={`sy-ticket-btn px-3 py-1.5 font-display text-xs font-extrabold capitalize ${
                  win === w ? "bg-sy-mango text-sy-ink" : "bg-white text-sy-ink"
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {loading ? (
        <TicketCard stationCode="SYNC" routeLabel="Fetching Departure Board" tone="sky">
          <p className="font-display text-sm font-bold text-sy-ink">Loading standings...</p>
        </TicketCard>
      ) : scope === "personal_best" && data?.personalBest ? (
        <TicketCard stationCode="ODOMETER" routeLabel="My Personal Bests & Climbs" tone="teal">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border-2 border-sy-ink bg-sy-cream p-4 tabular-nums">
              <p className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
                This Week vs Last
              </p>
              <p className="mt-1 font-display text-2xl font-extrabold text-sy-ink">
                {data.personalBest.currentWeekKm} km
              </p>
              <p className="mt-1 text-xs font-bold text-sy-teal">
                {data.personalBest.weeklyDeltaKm >= 0
                  ? `+${data.personalBest.weeklyDeltaKm} km over last week`
                  : `${data.personalBest.currentWeekKm} km clocked this week`}
              </p>
            </div>
            <div className="rounded-2xl border-2 border-sy-ink bg-sy-cream p-4 tabular-nums">
              <p className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
                Best Week / Day
              </p>
              <p className="mt-1 font-display text-2xl font-extrabold text-sy-ink">
                {data.personalBest.bestWeekKm} km
              </p>
              <p className="mt-1 text-xs font-bold text-sy-ink/75">
                Single day record: {data.personalBest.bestSingleDayKm} km
              </p>
            </div>
            <div className="rounded-2xl border-2 border-sy-ink bg-sy-cream p-4 tabular-nums">
              <p className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
                Best Month
              </p>
              <p className="mt-1 font-display text-2xl font-extrabold text-sy-ink">
                {data.personalBest.bestMonthKm} km
              </p>
              <p className="mt-1 text-xs font-bold text-sy-ink/75">
                Current month: {data.personalBest.currentMonthKm} km
              </p>
            </div>
            <div className="rounded-2xl border-2 border-sy-ink bg-sy-cream p-4 tabular-nums">
              <p className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
                Lifetime Journey
              </p>
              <p className="mt-1 font-display text-2xl font-extrabold text-sy-ink">
                {data.personalBest.lifetimeKm} km
              </p>
              <p className="mt-1 text-xs font-bold text-sy-ink/75">
                Longest streak: {data.personalBest.longestStreakDays} days
              </p>
            </div>
          </div>
        </TicketCard>
      ) : data ? (
        <TicketCard
          stationCode={`${data.entries.length} RIDERS`}
          routeLabel={
            data.leagueInfo
              ? `${data.leagueInfo.zoneName} • Top 5 Promote on Monday`
              : `${scope.replace("_", " ").toUpperCase()} Board (${effectiveWin})`
          }
          tone="mango"
        >
          {data.entries.length === 0 ? (
            <p className="font-display text-sm font-bold text-sy-ink/75">
              No public entries recorded for this window yet. Complete a daily quiz or coding task
              to lead the board!
            </p>
          ) : (
            <div className="space-y-2">
              {data.entries.map((entry) => (
                <div
                  key={`${entry.rank}-${entry.subjectKey}`}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-sy-ink px-4 py-3 ${
                    entry.isCurrentUser
                      ? "bg-sy-mango/45 shadow-ticket"
                      : entry.trackLabel === "PROMOTION_ZONE"
                        ? "bg-white"
                        : "bg-sy-cream/85"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border-2 border-sy-ink bg-white font-display text-sm font-extrabold text-sy-ink tabular-nums">
                      #{entry.rank}
                    </span>
                    <PassengerAvatar
                      variant={entry.avatarVariant}
                      isCurrentUser={entry.isCurrentUser}
                    />
                    <div>
                      <p className="font-display text-sm font-extrabold text-sy-ink">
                        {entry.displayName}
                        {entry.isCurrentUser ? " (You)" : ""}
                      </p>
                      <p className="text-xs font-bold text-sy-ink/70">
                        {entry.campusCode ?? "MSOT"}
                        {entry.isAnonymous ? " • Masked Alias" : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 tabular-nums">
                    <span
                      className={`rounded-full border border-sy-ink px-2.5 py-0.5 font-display text-[11px] font-extrabold ${
                        entry.trackLabel === "PROMOTION_ZONE"
                          ? "bg-sy-teal text-white"
                          : entry.trackLabel === "CLIMBING_TRACK"
                            ? "bg-sy-sky text-sy-ink"
                            : "bg-white text-sy-ink"
                      }`}
                    >
                      {entry.trackLabel === "PROMOTION_ZONE"
                        ? "Promotion Zone (Top 5)"
                        : entry.trackLabel === "CLIMBING_TRACK"
                          ? `Climbing Track (+${entry.progressDeltaKm} km)`
                          : "Steady Cruise"}
                    </span>
                    <span className="font-display text-base font-extrabold text-sy-ink">
                      {entry.score} km
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TicketCard>
      ) : null}
    </div>
  );
}
