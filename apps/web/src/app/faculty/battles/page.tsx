"use client";

import type { BattleProblemType, BattleTypeValue } from "@studyyatra/shared";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

interface CampusMeta {
  id: string;
  code: string;
  name: string;
}

interface SectionMeta {
  id: string;
  code: string;
  name: string;
  campusCode: string;
}

interface RuleMeta {
  key: string;
  label: string;
}

export default function FacultyBattleStudioPage(): JSX.Element {
  const [campuses, setCampuses] = useState<CampusMeta[]>([]);
  const [sections, setSections] = useState<SectionMeta[]>([]);
  const [rules, setRules] = useState<RuleMeta[]>([]);
  const [title, setTitle] = useState("");
  const [battleType, setBattleType] = useState<BattleTypeValue>("SECTION_VS_SECTION");
  const [problemType, setProblemType] = useState<BattleProblemType>("CODING");
  const [ruleKey, setRuleKey] = useState("CODING_PROBLEM");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [problemsJson, setProblemsJson] = useState(
    JSON.stringify(
      [
        { id: "p1", title: "Recursion Warmup", difficulty: "EASY" },
        { id: "p2", title: "Merge Sort Signal", difficulty: "MEDIUM" },
        { id: "p3", title: "Graph Express Route", difficulty: "HARD" },
      ],
      null,
      2,
    ),
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<{ campuses: CampusMeta[]; sections: SectionMeta[]; rules: RuleMeta[] }>(
      "/faculty/battles/metadata",
    )
      .then((res) => {
        setCampuses(res.campuses);
        setSections(res.sections);
        setRules(res.rules);
        if (res.sections.length >= 2 && res.sections[0] && res.sections[1]) {
          setSelectedIds([res.sections[0].id, res.sections[1].id]);
        }
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Faculty or Admin role is required to launch battles.",
        );
      });
  }, []);

  function toggleTarget(id: string): void {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleCreateBattle(e: FormEvent): Promise<void> {
    e.preventDefault();
    setNotice(null);
    setError(null);

    try {
      const problems = JSON.parse(problemsJson) as unknown[];
      const startsAt = new Date();
      const endsAt = new Date(startsAt.getTime() + durationMinutes * 60 * 1000);

      const res = await apiFetch<{ battle: { id: string; title: string } }>("/faculty/battles", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          battleType,
          problemType,
          ruleKey,
          teamTargetIds: selectedIds,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          problems,
        }),
      });
      setNotice(`Live Battle "${res.battle.title}" launched (${res.battle.id})!`);
      setTitle("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create battle.");
    }
  }

  const teamOptions =
    battleType === "SECTION_VS_SECTION"
      ? sections.map((s) => ({ id: s.id, label: `${s.campusCode} • ${s.name}` }))
      : campuses.map((c) => ({ id: c.id, label: `${c.code} • ${c.name}` }));

  return (
    <StationScene stationBanner="Stationmaster Control • Dispatch Team Battle">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-sy-ink">
              Faculty Battle Studio
            </h1>
            <p className="text-sm font-medium text-sy-ink/75">
              Schedule Station vs Station (Section) or Junction vs Junction (Campus) sprints with
              normalized scoring.
            </p>
          </div>
          <Link
            href="/battles"
            className="sy-ticket-btn bg-white px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
          >
            Open Live Arena
          </Link>
        </div>

        {notice ? (
          <div className="rounded-2xl border-2 border-sy-ink bg-sy-teal/20 p-3 font-display text-sm font-extrabold text-sy-ink">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="rounded-2xl border-2 border-sy-ink bg-sy-hibiscus/15 p-3 font-display text-sm font-extrabold text-sy-hibiscus">
            {error}
          </div>
        ) : null}

        <TicketCard stationCode="DISPATCH" routeLabel="Create Team Battle" tone="saffron">
          <form onSubmit={(e) => void handleCreateBattle(e)} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Battle Title
                </span>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Friday DSA Junction Sprint"
                  className="sy-input mt-1 bg-white"
                />
              </label>

              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Battle Format
                </span>
                <select
                  value={battleType}
                  onChange={(e) => {
                    const next = e.target.value as BattleTypeValue;
                    setBattleType(next);
                    setSelectedIds([]);
                  }}
                  className="sy-input mt-1 bg-white"
                >
                  <option value="SECTION_VS_SECTION">Station vs Station (Sections)</option>
                  <option value="CAMPUS_VS_CAMPUS">Junction vs Junction (Campuses)</option>
                </select>
              </label>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Problem Type
                </span>
                <select
                  value={problemType}
                  onChange={(e) => setProblemType(e.target.value as BattleProblemType)}
                  className="sy-input mt-1 bg-white"
                >
                  <option value="CODING">Verified Coding Sprint</option>
                  <option value="QUIZ">Speed Quiz Sprint</option>
                </select>
              </label>

              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  XP Engine Rule
                </span>
                <select
                  value={ruleKey}
                  onChange={(e) => setRuleKey(e.target.value)}
                  className="sy-input mt-1 bg-white"
                >
                  {rules.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.key}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Window Duration (minutes)
                </span>
                <input
                  type="number"
                  min={5}
                  max={10080}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="sy-input mt-1 bg-white"
                />
              </label>
            </div>

            <div>
              <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                Competing Teams (Pick 2+)
              </span>
              <div className="mt-2 flex flex-wrap gap-2">
                {teamOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleTarget(opt.id)}
                    className={`sy-ticket-btn px-3 py-1.5 font-display text-xs font-extrabold ${
                      selectedIds.includes(opt.id)
                        ? "bg-sy-teal text-white"
                        : "bg-white text-sy-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block">
              <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                Problem Set (JSON)
              </span>
              <textarea
                rows={6}
                value={problemsJson}
                onChange={(e) => setProblemsJson(e.target.value)}
                className="sy-input mt-1 bg-white font-mono text-xs"
              />
            </label>

            <button
              type="submit"
              disabled={selectedIds.length < 2}
              className="sy-ticket-btn bg-sy-mango px-5 py-2.5 font-display text-sm font-extrabold text-sy-ink disabled:opacity-50"
            >
              Launch Live Battle
            </button>
          </form>
        </TicketCard>
      </div>
    </StationScene>
  );
}
