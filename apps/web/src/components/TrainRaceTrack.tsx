"use client";

import type { BattleTeamScoreView } from "@studyyatra/shared";
import { motion, useReducedMotion } from "framer-motion";
import { LocomotiveDoodle } from "@/components/DoodleIcons";

const TEAM_COLORS = ["#FF9F1C", "#0FA3B1", "#EF476F", "#FFD23F", "#6EC6FF"];

export function TrainRaceTrack({
  teams,
  normalizationExplanation,
}: {
  teams: BattleTeamScoreView[];
  normalizationExplanation: string;
}): JSX.Element {
  const prefersReducedMotion = useReducedMotion();
  const maxAvg = Math.max(...teams.map((t) => t.perParticipantAvg), 10);

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        {teams.map((team, idx) => {
          const pct = Math.min(92, Math.max(4, Math.round((team.perParticipantAvg / maxAvg) * 88)));
          const accent = TEAM_COLORS[idx % TEAM_COLORS.length] ?? "#FF9F1C";

          return (
            <div
              key={team.id}
              className={`rounded-2xl border-2 border-sy-ink p-4 ${
                team.isLeading ? "bg-sy-mango/25 shadow-ticket" : "bg-white"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border-2 border-sy-ink bg-sy-cream font-display text-xs font-extrabold text-sy-ink tabular-nums">
                    #{team.rank}
                  </span>
                  <h3 className="font-display text-base font-extrabold text-sy-ink">
                    {team.teamName}
                  </h3>
                  {team.isLeading ? (
                    <span className="rounded-full border border-sy-ink bg-sy-teal px-2 py-0.5 font-display text-[11px] font-extrabold text-white">
                      Leading Express
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-3 font-display text-xs font-extrabold text-sy-ink tabular-nums">
                  <span className="rounded-full border border-sy-ink bg-sy-cream px-2.5 py-0.5">
                    Avg: {team.perParticipantAvg} km / participant
                  </span>
                  <span>
                    Total: {team.totalXp} km ({team.participantCount} riders •{" "}
                    {team.submissionCount} subs)
                  </span>
                </div>
              </div>

              {/* Railway track with animated locomotive */}
              <div className="relative mt-4 h-12 overflow-hidden rounded-xl border-2 border-sy-ink bg-sy-cream px-2">
                {/* Rail line & wooden sleepers */}
                <div
                  className="absolute inset-x-3 top-8 h-1.5 rounded-full bg-sy-ink"
                  aria-hidden="true"
                />
                <div
                  className="absolute inset-x-3 top-7 h-3 border-t-2 border-dashed border-sy-ink/40"
                  aria-hidden="true"
                />
                <div
                  className="absolute right-2 top-2 bottom-2 w-1.5 rounded-full bg-sy-hibiscus"
                  aria-hidden="true"
                  title="Terminus Finish Line"
                />

                <motion.div
                  className="absolute top-1.5 flex items-center gap-1"
                  initial={prefersReducedMotion ? false : { left: "4%" }}
                  animate={{ left: `${pct}%` }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 120, damping: 18 }
                  }
                  style={{ transform: "translateX(-15%)" }}
                >
                  <span
                    className="rounded-md border-2 border-sy-ink px-1.5 py-0.5 font-display text-[10px] font-extrabold text-sy-ink"
                    style={{ backgroundColor: accent }}
                  >
                    {team.teamKey}
                  </span>
                  <LocomotiveDoodle className="h-8 w-10" />
                </motion.div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl border-2 border-dashed border-sy-ink bg-sy-sky/25 p-3 text-xs font-bold text-sy-ink">
        {normalizationExplanation}
      </div>
    </div>
  );
}
