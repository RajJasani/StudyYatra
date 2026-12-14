"use client";

import type { BattleScoreboardView } from "@studyyatra/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { TrainRaceTrack } from "@/components/TrainRaceTrack";
import { apiFetch } from "@/lib/apiClient";

export default function LiveBattleRoomPage(): JSX.Element {
  const params = useParams<{ id: string }>();
  const battleId = params.id;

  const [battle, setBattle] = useState<BattleScoreboardView | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [liveStatus, setLiveStatus] = useState<"socket" | "polling">("polling");
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadScoreboard = useCallback(async () => {
    try {
      const res = await apiFetch<{ battle: BattleScoreboardView }>(`/battles/${battleId}`);
      setBattle(res.battle);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load battle scoreboard.");
    }
  }, [battleId]);

  useEffect(() => {
    void loadScoreboard();
  }, [loadScoreboard]);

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
      });

      socket.on("connect", () => {
        setLiveStatus("socket");
        socket?.emit("join:battle", { battleId });
      });

      socket.on("battle:update", (updated: BattleScoreboardView) => {
        if (updated.id === battleId) {
          setBattle(updated);
        }
      });

      socket.on("battle:closed", (finalBoard: BattleScoreboardView) => {
        if (finalBoard.id === battleId) {
          setBattle(finalBoard);
        }
      });

      socket.on("connect_error", () => setLiveStatus("polling"));
      socket.on("disconnect", () => setLiveStatus("polling"));
    } catch {
      setLiveStatus("polling");
    }

    const timer = setInterval(() => {
      if (liveStatus === "polling") {
        void loadScoreboard();
      }
    }, 5_000);

    return () => {
      clearInterval(timer);
      socket?.disconnect();
    };
  }, [battleId, liveStatus, loadScoreboard]);

  async function handleSubmitProblem(problemId: string): Promise<void> {
    if (!battle) return;
    setSubmittingId(problemId);
    setFeedback(null);
    setError(null);

    try {
      const body =
        battle.problemType === "QUIZ"
          ? {
              problemId,
              selectedOptionIndex: selectedAnswers[problemId] ?? 0,
            }
          : { problemId };

      const res = await apiFetch<{
        status: string;
        duplicate: boolean;
        expectedXp: number;
      }>(`/battles/${battle.id}/submit`, {
        method: "POST",
        body: JSON.stringify(body),
      });

      setFeedback(
        res.duplicate
          ? "Submission already counted for your team (idempotent guard)."
          : `Submission queued into battle stream! (+${res.expectedXp} km credited toward team)`,
      );
      await loadScoreboard();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit.");
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <StationScene stationBanner="Live Battle Telegraph • Express Race">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-sy-ink">
              {battle?.title ?? "Battle Scoreboard"}
            </h1>
            {battle ? (
              <p className="text-sm font-bold text-sy-ink/75">
                Status: {battle.status} • Deadline:{" "}
                {new Date(battle.endsAt).toLocaleString("en-IN")}
                {battle.viewerTeamKey ? ` • Competing on ${battle.viewerTeamKey}` : ""}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full border-2 border-sy-ink px-3 py-1 font-display text-xs font-extrabold ${
                liveStatus === "socket" ? "bg-sy-teal text-white" : "bg-sy-mango text-sy-ink"
              }`}
            >
              {liveStatus === "socket" ? "Live Race Socket" : "Auto-Polling (5s)"}
            </span>
            <Link
              href="/battles"
              className="sy-ticket-btn bg-white px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
            >
              All Battles
            </Link>
          </div>
        </div>

        {feedback ? (
          <div className="rounded-2xl border-2 border-sy-ink bg-sy-teal/20 p-3 font-display text-sm font-extrabold text-sy-ink">
            {feedback}
          </div>
        ) : null}
        {error ? (
          <div className="rounded-2xl border-2 border-sy-ink bg-sy-hibiscus/15 p-3 font-display text-sm font-extrabold text-sy-hibiscus">
            {error}
          </div>
        ) : null}

        {battle ? (
          <>
            <TicketCard
              stationCode={battle.status}
              routeLabel="Live Normalized Train Race"
              tone="saffron"
            >
              <TrainRaceTrack
                teams={battle.teams}
                normalizationExplanation={battle.normalizationFormulaExplanation}
              />
            </TicketCard>

            <div className="grid gap-6 lg:grid-cols-2">
              <TicketCard
                stationCode={battle.problemType}
                routeLabel={`Battle Problem Set (${battle.ruleKey})`}
                tone="sky"
              >
                <div className="space-y-4">
                  {battle.problems.map((prob) => (
                    <div key={prob.id} className="rounded-2xl border-2 border-sy-ink bg-white p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-extrabold text-sy-ink">
                          {prob.title}
                        </h3>
                        <span className="rounded-full border border-sy-ink bg-sy-mango px-2 py-0.5 font-display text-[11px] font-extrabold text-sy-ink">
                          {prob.difficulty}
                        </span>
                      </div>
                      {prob.prompt ? (
                        <p className="mt-2 text-xs text-sy-ink/80">{prob.prompt}</p>
                      ) : null}
                      {battle.problemType === "QUIZ" && prob.options ? (
                        <div className="mt-3 space-y-1.5">
                          {prob.options.map((opt, idx) => (
                            <label
                              key={`${prob.id}-${idx}`}
                              className="flex cursor-pointer items-center gap-2 rounded-xl border border-sy-ink/30 px-3 py-1.5 text-xs font-bold text-sy-ink"
                            >
                              <input
                                type="radio"
                                name={`q-${prob.id}`}
                                checked={(selectedAnswers[prob.id] ?? -1) === idx}
                                onChange={() =>
                                  setSelectedAnswers((prev) => ({ ...prev, [prob.id]: idx }))
                                }
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      ) : null}

                      <button
                        type="button"
                        disabled={battle.status !== "LIVE" || submittingId === prob.id}
                        onClick={() => void handleSubmitProblem(prob.id)}
                        className="sy-ticket-btn mt-3 bg-sy-teal px-4 py-1.5 font-display text-xs font-extrabold text-white disabled:opacity-50"
                      >
                        {battle.status === "LIVE"
                          ? submittingId === prob.id
                            ? "Queuing..."
                            : "Submit Solution"
                          : "Submissions Locked"}
                      </button>
                    </div>
                  ))}
                </div>
              </TicketCard>

              <TicketCard
                stationCode="MVPs"
                routeLabel="Top Contributors (Privacy Protected)"
                tone="mango"
              >
                {battle.mvps.length === 0 ? (
                  <p className="font-display text-sm font-bold text-sy-ink/75">
                    Be the first passenger to score kilometres for your team!
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {battle.mvps.map((mvp) => (
                      <li
                        key={`${mvp.rank}-${mvp.subjectKey}`}
                        className="flex items-center justify-between rounded-2xl border-2 border-sy-ink bg-white px-4 py-3"
                      >
                        <div>
                          <p className="font-display text-sm font-extrabold text-sy-ink">
                            #{mvp.rank} {mvp.displayName}
                            {mvp.isCurrentUser ? " (You)" : ""}
                          </p>
                          <p className="text-xs font-bold text-sy-ink/70">
                            {mvp.teamName}
                            {mvp.isAnonymous ? " • Generic Avatar" : ""}
                          </p>
                        </div>
                        <span className="font-display text-sm font-extrabold text-sy-teal tabular-nums">
                          +{mvp.xpContributed} km
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </TicketCard>
            </div>
          </>
        ) : null}
      </div>
    </StationScene>
  );
}
