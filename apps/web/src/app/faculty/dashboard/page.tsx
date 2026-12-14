"use client";

import type { FacultyDashboardView } from "@studyyatra/shared";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { RailwayActivityTrack, RailwayStruggleMap } from "@/components/RailwayCharts";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

export default function FacultyDashboardPage(): JSX.Element {
  const [dashboard, setDashboard] = useState<FacultyDashboardView | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nudgingId, setNudgingId] = useState<string | null>(null);
  const [voidEventId, setVoidEventId] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [submittingVoid, setSubmittingVoid] = useState(false);

  const loadDashboard = useCallback(async (sectionIdFilter: string, forceRefresh = false) => {
    setError(null);
    const params = new URLSearchParams();
    if (sectionIdFilter) params.set("sectionId", sectionIdFilter);
    if (forceRefresh) params.set("refresh", "true");
    const query = params.toString();
    const data = await apiFetch<FacultyDashboardView>(
      `/faculty/dashboard${query ? `?${query}` : ""}`,
    );
    setDashboard(data);
  }, []);

  useEffect(() => {
    setLoading(true);
    void loadDashboard(selectedSectionId)
      .catch((err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Faculty or Admin access is required to view this section dashboard.",
        );
      })
      .finally(() => {
        setLoading(false);
      });
  }, [loadDashboard, selectedSectionId]);

  async function handleGentleNudge(studentId: string, label: string): Promise<void> {
    setNotice(null);
    setError(null);
    setNudgingId(studentId);
    try {
      const res = await apiFetch<{
        nudged: boolean;
        alreadyNudgedToday: boolean;
        localDateKey: string;
      }>(`/faculty/students/${studentId}/nudge`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (res.alreadyNudgedToday) {
        setNotice(`${label} already received a supportive Chai Break check-in today.`);
      } else {
        setNotice(
          `Private gentle nudge delivered to ${label} (${res.localDateKey}) — zero public shaming.`,
        );
      }
      await loadDashboard(selectedSectionId, true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not send gentle nudge.");
    } finally {
      setNudgingId(null);
    }
  }

  async function handleQuickQuestionApprove(questionId: string): Promise<void> {
    setNotice(null);
    setError(null);
    try {
      await apiFetch(`/faculty/questions/${questionId}/review`, {
        method: "POST",
        body: JSON.stringify({ action: "APPROVE" }),
      });
      setNotice("Question approved and added to the live syllabus quiz bank.");
      await loadDashboard(selectedSectionId, true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not approve question.");
    }
  }

  async function handleVoidXp(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!voidEventId.trim() || !voidReason.trim()) return;
    setNotice(null);
    setError(null);
    setSubmittingVoid(true);
    try {
      await apiFetch(`/faculty/xp-events/${voidEventId.trim()}/void`, {
        method: "POST",
        body: JSON.stringify({ voidReason: voidReason.trim() }),
      });
      setNotice(
        `XP entry '${voidEventId.trim()}' voided with AuditLog entry & calm student notice.`,
      );
      setVoidEventId("");
      setVoidReason("");
      await loadDashboard(selectedSectionId, true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not void XP entry.");
    } finally {
      setSubmittingVoid(false);
    }
  }

  const exportUrl = `/api/sy/faculty/dashboard/export${
    selectedSectionId ? `?sectionId=${encodeURIComponent(selectedSectionId)}` : ""
  }`;

  return (
    <StationScene stationBanner="Stationmaster Desk • Assigned Sections Analytics">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-sy-ink">
              Faculty Stationmaster Dashboard
            </h1>
            <p className="text-sm font-semibold text-sy-ink/75">
              Scoped strictly to your assigned MSOT sections — live engagement, struggling topic
              stations, private 5+ day nudges, approvals, and anonymous-safe CSV export.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={exportUrl}
              className="sy-ticket-btn bg-sy-teal px-4 py-2 font-display text-xs font-extrabold text-white"
            >
              Export Privacy-Safe CSV
            </a>
            <button
              type="button"
              onClick={() => void loadDashboard(selectedSectionId, true)}
              className="sy-ticket-btn bg-sy-mango px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
            >
              Refresh Snapshot
            </button>
            <Link
              href="/"
              className="sy-ticket-btn bg-white px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
            >
              Back to Lobby
            </Link>
          </div>
        </div>

        {notice ? (
          <div className="rounded-2xl border-[2.5px] border-sy-ink bg-sy-teal/20 p-3 font-display text-sm font-extrabold text-sy-ink">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="rounded-2xl border-[2.5px] border-sy-ink bg-sy-hibiscus/15 p-3 font-display text-sm font-extrabold text-sy-hibiscus">
            {error}
          </div>
        ) : null}

        {loading && !dashboard ? (
          <TicketCard stationCode="SYNC" routeLabel="Loading Section Telemetry" tone="sky">
            <p className="font-display text-sm font-bold text-sy-ink">
              Aggregating section routes, quiz accuracy stations, and silent rider alerts...
            </p>
          </TicketCard>
        ) : null}

        {dashboard ? (
          <>
            {/* Section Filter & Cache Badge */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[2.5px] border-sy-ink bg-white p-4 shadow-ticket">
              <div className="flex flex-wrap items-center gap-3">
                <label className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Section Scope
                  <select
                    value={selectedSectionId}
                    onChange={(e) => setSelectedSectionId(e.target.value)}
                    className="sy-input ml-3 inline-block w-auto bg-sy-cream py-1.5"
                  >
                    <option value="">All My Assigned Sections ({dashboard.sections.length})</option>
                    {dashboard.sections.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {sec.campusCode} • {sec.code} ({sec.studentCount} riders)
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-display text-xs font-extrabold text-sy-ink/75">
                <span className="rounded-full border-2 border-sy-ink bg-sy-cream px-2.5 py-0.5">
                  Source: {dashboard.aggregationSource}
                </span>
                <span className="rounded-full border-2 border-sy-ink bg-sy-sky px-2.5 py-0.5 text-sy-ink">
                  {dashboard.cacheHit ? "Redis Cache Hit" : "Fresh Aggregation"}
                </span>
              </div>
            </div>

            {/* 4 Odometer KPI Tickets */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <TicketCard stationCode="DAILY" routeLabel="Daily Active Riders" tone="teal">
                <p className="font-display text-3xl font-extrabold text-sy-ink tabular-nums">
                  {dashboard.metrics.dailyActiveStudents}{" "}
                  <span className="text-base font-bold text-sy-ink/65">
                    / {dashboard.metrics.totalStudents}
                  </span>
                </p>
                <p className="mt-1 text-xs font-bold text-sy-ink/75 tabular-nums">
                  {dashboard.metrics.dailyActivePct}% active today (IST)
                </p>
              </TicketCard>

              <TicketCard stationCode="7-DAY" routeLabel="Weekly Active Riders" tone="saffron">
                <p className="font-display text-3xl font-extrabold text-sy-ink tabular-nums">
                  {dashboard.metrics.weeklyActiveStudents}{" "}
                  <span className="text-base font-bold text-sy-ink/65">
                    / {dashboard.metrics.totalStudents}
                  </span>
                </p>
                <p className="mt-1 text-xs font-bold text-sy-ink/75 tabular-nums">
                  {dashboard.metrics.weeklyActivePct}% active in last 7 days
                </p>
              </TicketCard>

              <TicketCard stationCode="QUIZ%" routeLabel="7d Quiz Completion" tone="mango">
                <p className="font-display text-3xl font-extrabold text-sy-ink tabular-nums">
                  {dashboard.metrics.quizCompletionRatePct}%
                </p>
                <p className="mt-1 text-xs font-bold text-sy-ink/75 tabular-nums">
                  {dashboard.metrics.quizCompletions7d} completions (7d) •{" "}
                  {dashboard.metrics.quizCompletionsToday} today
                </p>
              </TicketCard>

              <TicketCard stationCode="ALERTS" routeLabel="Action Queue" tone="hibiscus">
                <p className="font-display text-3xl font-extrabold text-sy-ink tabular-nums">
                  {dashboard.metrics.silentStudentsCount}{" "}
                  <span className="text-sm font-bold text-sy-ink/70">silent 5+d</span>
                </p>
                <p className="mt-1 text-xs font-bold text-sy-ink/75 tabular-nums">
                  {dashboard.metrics.pendingQuestionsCount} pending Qs •{" "}
                  {dashboard.metrics.openFlagsCount} open flags
                </p>
              </TicketCard>
            </div>

            {/* 14-Day Signal Yard Activity Chart */}
            <TicketCard
              stationCode="SIGNALS"
              routeLabel="14-Day Daily Activity & Quiz Completions"
              tone="teal"
            >
              <RailwayActivityTrack
                points={dashboard.dailyActivitySeries}
                totalStudents={dashboard.metrics.totalStudents}
              />
            </TicketCard>

            {/* Struggling Topics Railway Map Heatmap */}
            <TicketCard
              stationCode="HEATMAP"
              routeLabel="Struggling Topics Railway Map (Avg Quiz Accuracy per Station)"
              tone="saffron"
            >
              <RailwayStruggleMap stations={dashboard.topicHeatmap} />
            </TicketCard>

            {/* Silent Students 5+ Days + Pending Questions */}
            <div className="grid gap-6 lg:grid-cols-2">
              <TicketCard
                stationCode="SILENT 5D+"
                routeLabel="Students Silent for 5+ Days (Private Check-In)"
                tone="sky"
              >
                <p className="mb-3 text-xs font-bold text-sy-ink/75">
                  Send a private, supportive Chai Break nudge — never displayed on any public board.
                </p>
                {dashboard.silentStudents.length === 0 ? (
                  <p className="text-sm font-semibold text-sy-ink/70">
                    All riders in your section(s) have checked in within the last 5 days!
                  </p>
                ) : (
                  <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                    {dashboard.silentStudents.map((st) => (
                      <div
                        key={st.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-sy-ink bg-sy-cream p-3"
                      >
                        <div>
                          <p className="font-display text-sm font-extrabold text-sy-ink">
                            {st.name}{" "}
                            <span className="ml-1 rounded-full border border-sy-ink bg-white px-2 py-0.5 text-[11px]">
                              {st.sectionCode}
                            </span>
                            {st.isAnonymous ? (
                              <span className="ml-1 rounded-full border border-sy-ink bg-sy-mango px-2 py-0.5 text-[11px]">
                                Alias: {st.displayAlias}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-xs font-bold text-sy-ink/75 tabular-nums">
                            Silent for {st.daysSilent} days{" "}
                            {st.lastActiveAt
                              ? `• Last active ${new Date(st.lastActiveAt).toLocaleDateString()}`
                              : "• No activity recorded"}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={st.nudgedToday || nudgingId === st.id}
                          onClick={() => void handleGentleNudge(st.id, st.name)}
                          className={`sy-ticket-btn px-3 py-1.5 font-display text-xs font-extrabold ${
                            st.nudgedToday
                              ? "cursor-not-allowed bg-white text-sy-ink/60"
                              : "bg-sy-teal text-white"
                          }`}
                        >
                          {st.nudgedToday
                            ? "Nudged Today"
                            : nudgingId === st.id
                              ? "Sending..."
                              : "Send Gentle Nudge"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </TicketCard>

              <TicketCard
                stationCode="APPROVALS"
                routeLabel="Pending Question Approvals & Section Flags"
                tone="mango"
                stub={
                  <Link
                    href="/faculty/questions"
                    className="font-display text-xs font-extrabold text-sy-ink underline"
                  >
                    Open Full Question Bank &amp; AI Approval Studio →
                  </Link>
                }
              >
                <div className="space-y-4">
                  <div>
                    <h3 className="font-display text-sm font-extrabold uppercase text-sy-ink">
                      Pending Draft Questions ({dashboard.metrics.pendingQuestionsCount})
                    </h3>
                    {dashboard.pendingQuestions.length === 0 ? (
                      <p className="mt-1 text-xs font-semibold text-sy-ink/70">
                        Zero pending draft questions in queue.
                      </p>
                    ) : (
                      <div className="mt-2 max-h-44 space-y-2 overflow-y-auto">
                        {dashboard.pendingQuestions.map((q) => (
                          <div
                            key={q.id}
                            className="flex items-start justify-between gap-2 rounded-xl border-2 border-sy-ink bg-sy-cream p-2.5"
                          >
                            <div className="min-w-0">
                              <span className="font-display text-[11px] font-extrabold text-sy-ink">
                                {q.courseCode} • {q.stationCode} • {q.source} • {q.difficulty}
                              </span>
                              <p className="line-clamp-2 text-xs font-semibold text-sy-ink">
                                {q.prompt}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleQuickQuestionApprove(q.id)}
                              className="sy-ticket-btn shrink-0 bg-sy-teal px-2.5 py-1 font-display text-[11px] font-extrabold text-white"
                            >
                              Approve
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="border-t-2 border-dashed border-sy-ink/25 pt-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-sm font-extrabold uppercase text-sy-ink">
                        Anti-Gaming Flags in Your Sections ({dashboard.flaggedItems.length})
                      </h3>
                      <Link
                        href="/admin/integrity"
                        className="font-display text-xs font-extrabold text-sy-hibiscus underline"
                      >
                        Integrity Console →
                      </Link>
                    </div>
                    {dashboard.flaggedItems.length === 0 ? (
                      <p className="mt-1 text-xs font-semibold text-sy-ink/70">
                        No flagged integrity events in your sections.
                      </p>
                    ) : (
                      <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
                        {dashboard.flaggedItems.map((flag) => (
                          <div
                            key={flag.id}
                            className="rounded-xl border-2 border-sy-ink bg-white p-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1 font-display font-extrabold text-sy-ink">
                              <span>
                                {flag.flagType} • {flag.studentName ?? "Unknown"} (
                                {flag.sectionCode ?? "N/A"})
                              </span>
                              <span className="rounded-full border border-sy-ink bg-sy-mango px-2 py-0.5 text-[10px]">
                                {flag.status}
                              </span>
                            </div>
                            <p className="mt-1 font-semibold text-sy-ink/80">{flag.summary}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </TicketCard>
            </div>

            {/* Section-Scoped XP Void Override Tool */}
            <TicketCard
              stationCode="VOID XP"
              routeLabel="Faculty Override — Void Section XP Event with Logged Reason"
              tone="hibiscus"
            >
              <div className="grid gap-6 lg:grid-cols-2">
                <form onSubmit={(e) => void handleVoidXp(e)} className="space-y-3">
                  <label className="block">
                    <span className="block font-display text-xs font-extrabold uppercase text-sy-ink">
                      Select or Paste XP Event ID (Own Sections Only)
                    </span>
                    <input
                      required
                      value={voidEventId}
                      onChange={(e) => setVoidEventId(e.target.value)}
                      placeholder="Select a row from right or paste ID..."
                      className="sy-input mt-1 block w-full bg-white"
                    />
                  </label>
                  <label className="block">
                    <span className="block font-display text-xs font-extrabold uppercase text-sy-ink">
                      Logged Reason (Required for AuditLog &amp; Student Notice)
                    </span>
                    <textarea
                      required
                      rows={2}
                      value={voidReason}
                      onChange={(e) => setVoidReason(e.target.value)}
                      placeholder="Duplicate claim or verified collusion during lab session."
                      className="sy-input mt-1 block w-full bg-white"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={submittingVoid}
                    className="sy-ticket-btn bg-sy-hibiscus px-4 py-2 font-display text-xs font-extrabold text-white"
                  >
                    {submittingVoid ? "Voiding..." : "Void XP Event & Notify Neutrally"}
                  </button>
                </form>

                <div>
                  <p className="font-display text-xs font-extrabold uppercase text-sy-ink">
                    Recent Active XP Events in Your Sections (Click to Select)
                  </p>
                  <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
                    {dashboard.recentXpEvents.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setVoidEventId(ev.id)}
                        className={`flex w-full items-center justify-between rounded-xl border-2 border-sy-ink p-2 text-left text-xs ${
                          voidEventId === ev.id ? "bg-sy-mango" : "bg-sy-cream hover:bg-white"
                        }`}
                      >
                        <span className="font-display font-extrabold text-sy-ink">
                          {ev.studentName} ({ev.sectionCode}) • {ev.ruleKey}
                        </span>
                        <span className="font-display font-extrabold text-sy-teal tabular-nums">
                          +{ev.amount} km
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </TicketCard>
          </>
        ) : null}
      </div>
    </StationScene>
  );
}
