"use client";

import type { BattleScoreboardView } from "@studyyatra/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { TrainRaceTrack } from "@/components/TrainRaceTrack";
import { apiFetch } from "@/lib/apiClient";

export default function BattlesArenaPage(): JSX.Element {
  const [battles, setBattles] = useState<BattleScoreboardView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiFetch<{ battles: BattleScoreboardView[] }>("/battles")
      .then((res) => {
        if (!cancelled) setBattles(res.battles);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Sign in to view Station vs Station duels.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <StationScene stationBanner="Platform 6 • Station vs Station & Junction Duels">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-sy-ink">
              Station vs Station Battles
            </h1>
            <p className="text-sm font-medium text-sy-ink/75">
              Live normalized team races between MSOT sections and campuses — small squads win via
              higher per-participant average!
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/faculty/battles"
              className="sy-ticket-btn bg-sy-mango px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
            >
              Faculty Battle Studio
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
          <TicketCard stationCode="AUTH" routeLabel="Boarding Pass Required" tone="hibiscus">
            <p className="font-bold text-sy-ink">{error}</p>
          </TicketCard>
        ) : null}

        {loading ? (
          <TicketCard stationCode="SYNC" routeLabel="Loading Active Signals" tone="sky">
            <p className="font-display text-sm font-bold text-sy-ink">Fetching battles...</p>
          </TicketCard>
        ) : battles.length === 0 ? (
          <TicketCard stationCode="DEPOT" routeLabel="No Battles Scheduled" tone="saffron">
            <p className="font-display text-sm font-bold text-sy-ink">
              No active Station vs Station battles right now. Faculty can launch a new sprint from
              Battle Studio!
            </p>
          </TicketCard>
        ) : (
          battles.map((battle) => (
            <TicketCard
              key={battle.id}
              stationCode={battle.status}
              routeLabel={`${battle.battleType === "SECTION_VS_SECTION" ? "Station vs Station" : "Junction vs Junction"} • ${battle.title}`}
              tone={
                battle.status === "LIVE"
                  ? "saffron"
                  : battle.status === "COMPLETED"
                    ? "teal"
                    : "sky"
              }
              stub={
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-display text-xs font-bold text-sy-ink/75">
                    Ends: {new Date(battle.endsAt).toLocaleString("en-IN")}
                    {battle.viewerTeamKey ? ` • Your Team: ${battle.viewerTeamKey}` : ""}
                  </span>
                  <Link
                    href={`/battles/${battle.id}`}
                    className="sy-ticket-btn bg-sy-mango px-4 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                  >
                    {battle.status === "LIVE" ? "Enter Live Race ->" : "View Scoreboard ->"}
                  </Link>
                </div>
              }
            >
              <TrainRaceTrack
                teams={battle.teams}
                normalizationExplanation={battle.normalizationFormulaExplanation}
              />
            </TicketCard>
          ))
        )}
      </div>
    </StationScene>
  );
}
