"use client";

import type {
  FacultyDailyActivityPoint,
  TopicHeatStatus,
  TopicStruggleStation,
} from "@studyyatra/shared";
import { useMemo, useState } from "react";

const HEAT_STYLE: Record<
  TopicHeatStatus,
  { badgeBg: string; cardBg: string; label: string; shortTag: string }
> = {
  STRUGGLING: {
    badgeBg: "bg-sy-hibiscus text-white",
    cardBg: "bg-sy-hibiscus/15",
    label: "Struggling (<55%)",
    shortTag: "Red Signal",
  },
  CAUTION: {
    badgeBg: "bg-sy-saffron text-sy-ink",
    cardBg: "bg-sy-saffron/20",
    label: "Needs Practice (55-74%)",
    shortTag: "Caution",
  },
  STEADY: {
    badgeBg: "bg-sy-mango text-sy-ink",
    cardBg: "bg-sy-mango/25",
    label: "Steady (75-84%)",
    shortTag: "Steady",
  },
  SMOOTH: {
    badgeBg: "bg-sy-teal text-white",
    cardBg: "bg-sy-teal/15",
    label: "Smooth (>=85%)",
    shortTag: "Clear",
  },
  NO_DATA: {
    badgeBg: "bg-sy-sky text-sy-ink",
    cardBg: "bg-sy-cream",
    label: "No Quiz Data Yet",
    shortTag: "Uncharted",
  },
};

export function RailwayActivityTrack({
  points,
  totalStudents,
}: {
  points: FacultyDailyActivityPoint[];
  totalStudents: number;
}): JSX.Element {
  const maxActive = Math.max(1, totalStudents, ...points.map((p) => p.activeStudents));
  const maxQuizzes = Math.max(1, ...points.map((p) => p.quizCompletions));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold uppercase text-sy-ink/80">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border-2 border-sy-ink bg-sy-teal" />
            Active Riders / Day
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border-2 border-sy-ink bg-sy-saffron" />
            Quizzes Completed
          </span>
        </div>
        <span className="tabular-nums">Roster Capacity: {totalStudents}</span>
      </div>

      <div className="overflow-x-auto rounded-2xl border-[2.5px] border-sy-ink bg-sy-cream p-4">
        <div className="grid min-w-[640px] grid-cols-[repeat(14,minmax(0,1fr))] items-end gap-2 border-b-[3px] border-sy-ink pb-2">
          {points.map((p) => {
            const activePct = Math.max(6, Math.round((p.activeStudents / maxActive) * 100));
            const quizPct = Math.max(6, Math.round((p.quizCompletions / maxQuizzes) * 100));
            return (
              <div
                key={p.dateKey}
                className="group flex flex-col items-center gap-1"
                title={`${p.dateKey}: ${p.activeStudents} active riders, ${p.quizCompletions} quizzes, ${p.totalXp} km`}
              >
                <div className="flex h-36 w-full items-end justify-center gap-1">
                  <div
                    className="w-3 rounded-t-md border-2 border-sy-ink bg-sy-teal transition-all"
                    style={{ height: `${p.activeStudents === 0 ? 4 : activePct}%` }}
                    aria-label={`${p.dateKey} active students ${p.activeStudents}`}
                  />
                  <div
                    className="w-3 rounded-t-md border-2 border-sy-ink bg-sy-saffron transition-all"
                    style={{ height: `${p.quizCompletions === 0 ? 4 : quizPct}%` }}
                    aria-label={`${p.dateKey} quiz completions ${p.quizCompletions}`}
                  />
                </div>
                <span className="font-display text-[10px] font-extrabold text-sy-ink tabular-nums">
                  {p.activeStudents}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-2 grid min-w-[640px] grid-cols-[repeat(14,minmax(0,1fr))] gap-2">
          {points.map((p) => (
            <div
              key={p.dateKey}
              className="text-center font-display text-[10px] font-bold text-sy-ink/75 tabular-nums"
            >
              {p.dateKey.slice(5)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function RailwayStruggleMap({
  stations,
}: {
  stations: TopicStruggleStation[];
}): JSX.Element {
  const [selectedId, setSelectedId] = useState<string | null>(
    stations.find((s) => s.status === "STRUGGLING")?.topicId ?? stations[0]?.topicId ?? null,
  );

  const groupedCourses = useMemo(() => {
    const map = new Map<
      string,
      {
        courseCode: string;
        routeName: string;
        routeColor: string;
        stations: TopicStruggleStation[];
      }
    >();
    for (const st of stations) {
      const curr = map.get(st.courseCode) ?? {
        courseCode: st.courseCode,
        routeName: st.routeName,
        routeColor: st.routeColor,
        stations: [],
      };
      curr.stations.push(st);
      map.set(st.courseCode, curr);
    }
    return Array.from(map.values());
  }, [stations]);

  const selectedStation = stations.find((s) => s.topicId === selectedId) ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold text-sy-ink">
        {(["STRUGGLING", "CAUTION", "STEADY", "SMOOTH", "NO_DATA"] as const).map((status) => (
          <span
            key={status}
            className={`rounded-full border-2 border-sy-ink px-2.5 py-0.5 font-display ${HEAT_STYLE[status].badgeBg}`}
          >
            {HEAT_STYLE[status].label}
          </span>
        ))}
      </div>

      {groupedCourses.map((course) => (
        <div
          key={course.courseCode}
          className="rounded-2xl border-[2.5px] border-sy-ink bg-sy-cream p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="inline-block h-4 w-4 rounded-full border-2 border-sy-ink"
                style={{ backgroundColor: course.routeColor }}
              />
              <h3 className="font-display text-base font-extrabold text-sy-ink">
                {course.routeName} ({course.courseCode})
              </h3>
            </div>
            <span className="font-display text-xs font-bold text-sy-ink/75">
              {course.stations.filter((s) => s.status === "STRUGGLING").length} struggling
              station(s)
            </span>
          </div>

          {/* Continuous Railway Track & Station Nodes */}
          <div className="relative">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-2 right-2 top-6 hidden h-2 rounded-full border-2 border-sy-ink bg-white md:block"
            />
            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {course.stations.map((st) => {
                const style = HEAT_STYLE[st.status];
                const isSelected = selectedId === st.topicId;
                return (
                  <button
                    key={st.topicId}
                    type="button"
                    onClick={() => setSelectedId(st.topicId)}
                    className={`relative z-10 flex flex-col justify-between rounded-xl border-[2.5px] border-sy-ink p-3 text-left transition-transform hover:-translate-y-0.5 ${style.cardBg} ${
                      isSelected ? "shadow-ticket ring-2 ring-sy-ink" : "bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full border-2 border-sy-ink px-2 py-0.5 font-display text-[11px] font-extrabold tabular-nums ${style.badgeBg}`}
                      >
                        {st.stationCode}
                      </span>
                      <span className="font-display text-sm font-extrabold text-sy-ink tabular-nums">
                        {st.accuracyPct !== null ? `${st.accuracyPct}%` : "—"}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 font-display text-xs font-extrabold text-sy-ink">
                      W{st.weekNumber}: {st.title}
                    </p>
                    <p className="mt-1 text-[11px] font-bold text-sy-ink/75 tabular-nums">
                      {st.totalAnswers > 0
                        ? `${st.correctAnswers}/${st.totalAnswers} correct • ${style.shortTag}`
                        : "Awaiting student attempts"}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ))}

      {selectedStation ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[2.5px] border-sy-ink bg-white p-4 shadow-ticket">
          <div>
            <p className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
              Selected Station • {selectedStation.courseCode} • Week {selectedStation.weekNumber}
            </p>
            <h4 className="font-display text-lg font-extrabold text-sy-ink">
              {selectedStation.stationCode} — {selectedStation.title}
            </h4>
            <p className="text-xs font-bold text-sy-ink/80 tabular-nums">
              Accuracy:{" "}
              {selectedStation.accuracyPct !== null
                ? `${selectedStation.accuracyPct}% (${selectedStation.correctAnswers}/${selectedStation.totalAnswers} quiz answers)`
                : "No student quiz answers recorded yet."}
            </p>
          </div>
          <span
            className={`rounded-full border-2 border-sy-ink px-3 py-1 font-display text-xs font-extrabold ${
              HEAT_STYLE[selectedStation.status].badgeBg
            }`}
          >
            {HEAT_STYLE[selectedStation.status].label}
          </span>
        </div>
      ) : null}
    </div>
  );
}
