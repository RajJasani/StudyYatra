"use client";

import type {
  AdminSystemHealthView,
  XpRulePreviewResult,
  XpRuleHistoryItem,
} from "@studyyatra/shared";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

type AdminTab = "xp-rules" | "badges-quests" | "leagues-battles" | "users" | "audit" | "health";

interface XpRuleRow {
  key: string;
  label: string;
  amount: number;
  formula: string | null;
  dailyCap: number | null;
  perSourceUnique: boolean;
  enabled: boolean;
  updatedAt: string;
}

interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  role: "STUDENT" | "FACULTY" | "ADMIN";
  campusId: string | null;
  campusCode: string | null;
  sectionId: string | null;
  sectionCode: string | null;
  displayAlias: string;
  emailVerified: boolean;
  isLocked: boolean;
  assignedSectionIds: string[];
}

interface SectionOption {
  id: string;
  code: string;
  name: string;
  campusId: string;
  campusCode: string;
}

export default function AdminDashboardPage(): JSX.Element {
  const [tab, setTab] = useState<AdminTab>("xp-rules");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // XP Rules tab
  const [rules, setRules] = useState<XpRuleRow[]>([]);
  const [ruleHistory, setRuleHistory] = useState<XpRuleHistoryItem[]>([]);
  const [editingKey, setEditingKey] = useState<string>("DAILY_QUIZ");
  const [draftAmount, setDraftAmount] = useState<number>(15);
  const [draftFormula, setDraftFormula] = useState<string>("BASE + 5 * correctCount");
  const [draftCap, setDraftCap] = useState<string>("1");
  const [draftUnique, setDraftUnique] = useState<boolean>(true);
  const [draftEnabled, setDraftEnabled] = useState<boolean>(true);
  const [saveReason, setSaveReason] = useState<string>("");
  const [previewResult, setPreviewResult] = useState<XpRulePreviewResult | null>(null);

  // Badges & Quests tab
  const [badges, setBadges] = useState<
    { id: string; code: string; name: string; category: string; awardedCount: number }[]
  >([]);
  const [quests, setQuests] = useState<
    {
      id: string;
      code: string;
      title: string;
      targetCount: number;
      rewardXp: number;
      active: boolean;
      completedCount: number;
    }[]
  >([]);

  // Leagues & Battles tab
  const [leagues, setLeagues] = useState<
    {
      id: string;
      weekStart: string;
      tier: number;
      zoneName: string;
      bracketNumber: number;
      memberCount: number;
      processedAt: string | null;
    }[]
  >([]);
  const [battles, setBattles] = useState<
    {
      id: string;
      title: string;
      battleType: string;
      status: string;
      startsAt: string;
      endsAt: string;
      teams: { id: string; teamName: string; totalXp: number; participantCount: number }[];
    }[]
  >([]);

  // Users & Roles tab
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [sections, setSections] = useState<SectionOption[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [editRole, setEditRole] = useState<"STUDENT" | "FACULTY" | "ADMIN">("STUDENT");
  const [editAssignedSections, setEditAssignedSections] = useState<string[]>([]);
  const [userReason, setUserReason] = useState("Updated platform role and section assignment");

  // Audit & Spikes tab
  const [auditLogs, setAuditLogs] = useState<
    {
      id: string;
      action: string;
      entityType: string;
      entityId: string;
      reason: string | null;
      createdAt: string;
      actor: { name: string; email: string } | null;
    }[]
  >([]);
  const [flags, setFlags] = useState<
    {
      id: string;
      flagType: string;
      severity: string;
      status: string;
      zScore: number | null;
      summary: string;
      user: { name: string; email: string } | null;
    }[]
  >([]);

  // System Health tab
  const [health, setHealth] = useState<AdminSystemHealthView | null>(null);

  const selectRuleForEdit = useCallback((r: XpRuleRow) => {
    setEditingKey(r.key);
    setDraftAmount(r.amount);
    setDraftFormula(r.formula ?? "");
    setDraftCap(r.dailyCap !== null ? String(r.dailyCap) : "");
    setDraftUnique(r.perSourceUnique);
    setDraftEnabled(r.enabled);
    setPreviewResult(null);
  }, []);

  const loadRulesTab = useCallback(async () => {
    const res = await apiFetch<{ rules: XpRuleRow[]; history: XpRuleHistoryItem[] }>(
      "/admin/xp-rules",
    );
    setRules(res.rules);
    setRuleHistory(res.history);
    const first = res.rules.find((r) => r.key === editingKey) ?? res.rules[0];
    if (first) {
      selectRuleForEdit(first);
    }
  }, [editingKey, selectRuleForEdit]);

  const loadBadgesTab = useCallback(async () => {
    const res = await apiFetch<{
      badges: typeof badges;
      quests: typeof quests;
    }>("/admin/badges-quests");
    setBadges(res.badges);
    setQuests(res.quests);
  }, []);

  const loadLeaguesTab = useCallback(async () => {
    const res = await apiFetch<{ leagues: typeof leagues; battles: typeof battles }>(
      "/admin/leagues-battles",
    );
    setLeagues(res.leagues);
    setBattles(res.battles);
  }, []);

  const loadUsersTab = useCallback(async (search: string) => {
    const query = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    const res = await apiFetch<{ users: AdminUserRow[]; sections: SectionOption[] }>(
      `/admin/users${query}`,
    );
    setUsers(res.users);
    setSections(res.sections);
  }, []);

  const loadAuditTab = useCallback(async () => {
    const [logsRes, queueRes] = await Promise.all([
      apiFetch<{ logs: typeof auditLogs }>("/admin/audit-logs"),
      apiFetch<{ flags: typeof flags }>("/admin/integrity/queue"),
    ]);
    setAuditLogs(logsRes.logs);
    setFlags(queueRes.flags);
  }, []);

  const loadHealthTab = useCallback(async () => {
    const res = await apiFetch<AdminSystemHealthView>("/admin/system-health");
    setHealth(res);
  }, []);

  useEffect(() => {
    setError(null);
    const loader =
      tab === "xp-rules"
        ? loadRulesTab()
        : tab === "badges-quests"
          ? loadBadgesTab()
          : tab === "leagues-battles"
            ? loadLeaguesTab()
            : tab === "users"
              ? loadUsersTab("")
              : tab === "audit"
                ? loadAuditTab()
                : loadHealthTab();

    void loader.catch((err: unknown) => {
      setError(
        err instanceof Error
          ? err.message
          : "Admin role is required to operate the StudyYatra Control Tower.",
      );
    });
  }, [tab, loadRulesTab, loadBadgesTab, loadLeaguesTab, loadUsersTab, loadAuditTab, loadHealthTab]);

  async function handlePreviewRule(): Promise<void> {
    setNotice(null);
    setError(null);
    try {
      const capNum = draftCap.trim() === "" ? null : Number.parseInt(draftCap, 10);
      const res = await apiFetch<XpRulePreviewResult>(`/admin/xp-rules/${editingKey}/preview`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(draftAmount),
          formula: draftFormula.trim() === "" ? null : draftFormula.trim(),
          dailyCap: Number.isNaN(capNum) ? null : capNum,
          perSourceUnique: draftUnique,
          enabled: draftEnabled,
        }),
      });
      setPreviewResult(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not preview XP rule effect.");
    }
  }

  async function handleSaveRule(e: FormEvent): Promise<void> {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const capNum = draftCap.trim() === "" ? null : Number.parseInt(draftCap, 10);
      await apiFetch(`/admin/xp-rules/${editingKey}`, {
        method: "PUT",
        body: JSON.stringify({
          amount: Number(draftAmount),
          formula: draftFormula.trim() === "" ? null : draftFormula.trim(),
          dailyCap: Number.isNaN(capNum) ? null : capNum,
          perSourceUnique: draftUnique,
          enabled: draftEnabled,
          reason: saveReason.trim(),
        }),
      });
      setNotice(
        `XP Rule '${editingKey}' updated live, Redis cache invalidated, and logged to AuditLog.`,
      );
      setSaveReason("");
      await loadRulesTab();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save XP rule.");
    }
  }

  async function handleToggleQuest(questId: string, nextActive: boolean): Promise<void> {
    setNotice(null);
    await apiFetch(`/admin/quests/${questId}`, {
      method: "PATCH",
      body: JSON.stringify({
        active: nextActive,
        reason: `Admin toggled quest active=${String(nextActive)}`,
      }),
    });
    setNotice(`Quest ${nextActive ? "activated" : "paused"} cleanly.`);
    await loadBadgesTab();
  }

  async function handleRunRollover(): Promise<void> {
    setNotice(null);
    await apiFetch("/admin/leagues/rollover", { method: "POST" });
    setNotice("Idempotent Weekly Railway Zone rollover executed.");
    await loadLeaguesTab();
  }

  async function handleCloseBattle(battleId: string): Promise<void> {
    setNotice(null);
    await apiFetch(`/faculty/battles/${battleId}/close`, { method: "POST" });
    setNotice("Team battle finalized and bonuses queued via XP Engine.");
    await loadLeaguesTab();
  }

  async function handleSaveUser(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!selectedUserId) return;
    setNotice(null);
    setError(null);
    try {
      await apiFetch(`/admin/users/${selectedUserId}`, {
        method: "PATCH",
        body: JSON.stringify({
          role: editRole,
          assignedSectionIds: editRole === "FACULTY" ? editAssignedSections : [],
          reason: userReason.trim(),
        }),
      });
      setNotice("User role & section permissions saved cleanly.");
      await loadUsersTab(userSearch);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update user.");
    }
  }

  async function handleUnlockUser(userId: string): Promise<void> {
    await apiFetch(`/admin/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({
        unlockAccount: true,
        verifyEmail: true,
        reason: "Admin manual account unlock and verification",
      }),
    });
    setNotice("User unlocked & verified.");
    await loadUsersTab(userSearch);
  }

  async function handleRunSpikeScan(): Promise<void> {
    setNotice(null);
    const res = await apiFetch<{
      clusters: { clustersDetected: number };
      spikes: { spikesDetected: number };
    }>("/admin/integrity/scan", { method: "POST" });
    setNotice(
      `Anomaly scan completed: ${res.clusters.clustersDetected} sharing clusters, ${res.spikes.spikesDetected} XP spikes.`,
    );
    await loadAuditTab();
  }

  async function handleResolveFlag(id: string, status: "REVIEWED" | "DISMISSED"): Promise<void> {
    await apiFetch(`/admin/integrity/flags/${id}/resolve`, {
      method: "POST",
      body: JSON.stringify({ status, resolutionNote: `Resolved as ${status} via Control Tower` }),
    });
    setNotice(`Integrity flag marked ${status}.`);
    await loadAuditTab();
  }

  async function handleRefreshMv(): Promise<void> {
    setNotice(null);
    const res = await apiFetch<{ refreshedAt: string; usedConcurrentSql: boolean }>(
      "/admin/dashboards/refresh",
      { method: "POST" },
    );
    setNotice(
      `Dashboard materialized views & Redis caches refreshed at ${res.refreshedAt} (concurrentSQL=${String(res.usedConcurrentSql)}).`,
    );
    await loadHealthTab();
  }

  const tabs: { id: AdminTab; label: string }[] = [
    { id: "xp-rules", label: "XP Rules & Preview" },
    { id: "badges-quests", label: "Badges & Quests" },
    { id: "leagues-battles", label: "Leagues & Battles" },
    { id: "users", label: "Users & Roles" },
    { id: "audit", label: "XP Spikes & AuditLog" },
    { id: "health", label: "System Health" },
  ];

  return (
    <StationScene stationBanner="Central Control Tower • Admin Governance">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-sy-ink">
              StudyYatra Admin Control Tower
            </h1>
            <p className="text-sm font-semibold text-sy-ink/75">
              Live XP rules engine with effect preview, badges/quests, leagues/battles, RBAC user
              management, spike audit queue, and Postgres/Redis health.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/faculty/dashboard"
              className="sy-ticket-btn bg-sy-teal px-4 py-2 font-display text-xs font-extrabold text-white"
            >
              Stationmaster View
            </Link>
            <Link
              href="/"
              className="sy-ticket-btn bg-white px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
            >
              Back to Lobby
            </Link>
          </div>
        </div>

        {/* Railway Dispatch Tab Selector */}
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`sy-ticket-btn px-4 py-2 font-display text-xs font-extrabold ${
                tab === t.id ? "bg-sy-saffron text-sy-ink" : "bg-white text-sy-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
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

        {/* TAB 1: XP RULES EDITOR + PREVIEW + CHANGE HISTORY */}
        {tab === "xp-rules" ? (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              <TicketCard
                stationCode="RULES"
                routeLabel="Server-Side XP Economy Rules"
                tone="saffron"
              >
                <div className="space-y-2">
                  {rules.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => selectRuleForEdit(r)}
                      className={`flex w-full items-center justify-between rounded-xl border-2 border-sy-ink p-3 text-left ${
                        editingKey === r.key ? "bg-sy-mango" : "bg-sy-cream hover:bg-white"
                      }`}
                    >
                      <div>
                        <p className="font-display text-sm font-extrabold text-sy-ink">
                          {r.key}{" "}
                          {!r.enabled ? (
                            <span className="ml-1 rounded-full border border-sy-ink bg-sy-hibiscus px-2 py-0.5 text-[10px] text-white">
                              DISABLED
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs font-semibold text-sy-ink/75">{r.label}</p>
                        <p className="mt-0.5 text-[11px] font-bold text-sy-ink/80">
                          Formula: {r.formula ?? "FIXED"} • Cap:{" "}
                          {r.dailyCap !== null ? `${r.dailyCap}/day` : "No cap"}
                        </p>
                      </div>
                      <span className="font-display text-lg font-extrabold text-sy-ink tabular-nums">
                        {r.amount} km
                      </span>
                    </button>
                  ))}
                </div>
              </TicketCard>

              <TicketCard
                stationCode={editingKey}
                routeLabel="Live Editor & Effect Preview"
                tone="teal"
              >
                <form onSubmit={(e) => void handleSaveRule(e)} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                        Base Amount (km)
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={draftAmount}
                        onChange={(e) => setDraftAmount(Number(e.target.value))}
                        className="sy-input mt-1 bg-white tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                        Daily Cap (blank = none)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={draftCap}
                        onChange={(e) => setDraftCap(e.target.value)}
                        placeholder="Unlimited"
                        className="sy-input mt-1 bg-white tabular-nums"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                      Formula (validated against @studyyatra/xp-engine)
                    </span>
                    <input
                      value={draftFormula}
                      onChange={(e) => setDraftFormula(e.target.value)}
                      placeholder="FIXED / BASE + 5 * correctCount / scorePercent / 2"
                      className="sy-input mt-1 bg-white font-mono text-xs"
                    />
                  </label>

                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="flex items-center gap-2 font-display text-xs font-extrabold text-sy-ink">
                      <input
                        type="checkbox"
                        checked={draftEnabled}
                        onChange={(e) => setDraftEnabled(e.target.checked)}
                      />
                      Rule Enabled
                    </label>
                    <label className="flex items-center gap-2 font-display text-xs font-extrabold text-sy-ink">
                      <input
                        type="checkbox"
                        checked={draftUnique}
                        onChange={(e) => setDraftUnique(e.target.checked)}
                      />
                      Enforce Per-Source Idempotency
                    </label>
                  </div>

                  <label className="block">
                    <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                      Change Reason (Required for AuditLog)
                    </span>
                    <input
                      required
                      value={saveReason}
                      onChange={(e) => setSaveReason(e.target.value)}
                      placeholder="Tune midterm quiz bonus weight"
                      className="sy-input mt-1 bg-white"
                    />
                  </label>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handlePreviewRule()}
                      className="sy-ticket-btn bg-sy-mango px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
                    >
                      Preview Effect Before Saving
                    </button>
                    <button
                      type="submit"
                      className="sy-ticket-btn bg-sy-teal px-4 py-2 font-display text-xs font-extrabold text-white"
                    >
                      Save Live Rule
                    </button>
                  </div>
                </form>

                {previewResult ? (
                  <div className="mt-4 rounded-xl border-2 border-sy-ink bg-sy-cream p-3 text-xs">
                    {!previewResult.valid ? (
                      <p className="font-display font-extrabold text-sy-hibiscus">
                        Validation Error: {previewResult.validationError}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <p className="font-display text-sm font-extrabold text-sy-ink">
                          7-Day Historical Projection ({previewResult.affectedEventsCount} events,{" "}
                          {previewResult.affectedStudentsCount} students)
                        </p>
                        <div className="grid grid-cols-3 gap-2 font-display font-extrabold tabular-nums">
                          <div className="rounded-lg border border-sy-ink bg-white p-2">
                            <span className="block text-[10px] text-sy-ink/70">Current 7d</span>
                            <span>{previewResult.currentTotalXp} km</span>
                          </div>
                          <div className="rounded-lg border border-sy-ink bg-white p-2">
                            <span className="block text-[10px] text-sy-ink/70">Projected 7d</span>
                            <span>{previewResult.projectedTotalXp} km</span>
                          </div>
                          <div className="rounded-lg border border-sy-ink bg-sy-mango p-2">
                            <span className="block text-[10px] text-sy-ink/70">Net Delta</span>
                            <span>
                              {previewResult.deltaXp >= 0 ? "+" : ""}
                              {previewResult.deltaXp} km ({previewResult.deltaPct}%)
                            </span>
                          </div>
                        </div>
                        <div className="space-y-1 pt-1">
                          {previewResult.scenarios.map((sc) => (
                            <div
                              key={sc.label}
                              className="flex items-center justify-between rounded border border-sy-ink/30 bg-white px-2 py-1 font-semibold tabular-nums"
                            >
                              <span>{sc.label}</span>
                              <span className="font-display font-extrabold text-sy-ink">
                                {sc.currentXp} → {sc.projectedXp} km
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </TicketCard>
            </div>

            <TicketCard stationCode="HISTORY" routeLabel="XP Rule Change History" tone="mango">
              {ruleHistory.length === 0 ? (
                <p className="text-xs font-semibold text-sy-ink/70">
                  No live XP rule edits recorded yet.
                </p>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {ruleHistory.map((h) => (
                    <div
                      key={h.id}
                      className="rounded-xl border-2 border-sy-ink bg-sy-cream p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap justify-between font-display font-extrabold text-sy-ink">
                        <span>
                          {h.ruleKey} • {h.actorName}
                        </span>
                        <span>{new Date(h.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="mt-0.5 font-semibold text-sy-ink/80">
                        Reason: {h.reason ?? "—"}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </TicketCard>
          </div>
        ) : null}

        {/* TAB 2: BADGES & QUESTS MANAGER */}
        {tab === "badges-quests" ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <TicketCard
              stationCode="QUESTS"
              routeLabel="Topic Quests Manager"
              tone="hibiscus"
              stub={
                <Link
                  href="/faculty/quests"
                  className="font-display text-xs font-extrabold text-sy-ink underline"
                >
                  Create New Badge or Quest in Studio →
                </Link>
              }
            >
              <div className="space-y-2">
                {quests.map((q) => (
                  <div
                    key={q.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-sy-ink bg-sy-cream p-3 text-xs"
                  >
                    <div>
                      <p className="font-display text-sm font-extrabold text-sy-ink">{q.title}</p>
                      <p className="font-semibold text-sy-ink/75 tabular-nums">
                        {q.code} • Target {q.targetCount} • Reward +{q.rewardXp} km •{" "}
                        {q.completedCount} riders finished
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleQuest(q.id, !q.active)}
                      className={`sy-ticket-btn px-3 py-1 font-display text-xs font-extrabold ${
                        q.active ? "bg-sy-teal text-white" : "bg-sy-mango text-sy-ink"
                      }`}
                    >
                      {q.active ? "Active (Pause)" : "Paused (Activate)"}
                    </button>
                  </div>
                ))}
              </div>
            </TicketCard>

            <TicketCard stationCode="STICKERS" routeLabel="Sticker Badges Catalog" tone="mango">
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {badges.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-xl border-2 border-sy-ink bg-white p-2.5 text-xs"
                  >
                    <div>
                      <p className="font-display font-extrabold text-sy-ink">
                        {b.name} ({b.code})
                      </p>
                      <p className="text-sy-ink/75">{b.category}</p>
                    </div>
                    <span className="rounded-full border-2 border-sy-ink bg-sy-cream px-2.5 py-0.5 font-display font-extrabold tabular-nums">
                      {b.awardedCount} unlocked
                    </span>
                  </div>
                ))}
              </div>
            </TicketCard>
          </div>
        ) : null}

        {/* TAB 3: LEAGUES & BATTLES MANAGER */}
        {tab === "leagues-battles" ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <TicketCard
              stationCode="ZONES"
              routeLabel="Railway Zone Leagues"
              tone="sky"
              stub={
                <button
                  type="button"
                  onClick={() => void handleRunRollover()}
                  className="sy-ticket-btn bg-sy-saffron px-4 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                >
                  Trigger Idempotent Weekly Rollover
                </button>
              }
            >
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {leagues.map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between rounded-xl border-2 border-sy-ink bg-sy-cream p-2.5 text-xs"
                  >
                    <div>
                      <p className="font-display font-extrabold text-sy-ink">
                        Tier {l.tier} {l.zoneName} • Bracket #{l.bracketNumber}
                      </p>
                      <p className="font-semibold text-sy-ink/75">
                        Week {l.weekStart} • {l.memberCount} riders
                      </p>
                    </div>
                    <span className="rounded-full border border-sy-ink bg-white px-2 py-0.5 font-display text-[10px] font-extrabold">
                      {l.processedAt ? "Rolled Over" : "Active"}
                    </span>
                  </div>
                ))}
              </div>
            </TicketCard>

            <TicketCard
              stationCode="BATTLES"
              routeLabel="Station vs Station Battles"
              tone="hibiscus"
              stub={
                <Link
                  href="/faculty/battles"
                  className="font-display text-xs font-extrabold text-sy-ink underline"
                >
                  Schedule New Team Battle →
                </Link>
              }
            >
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {battles.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-xl border-2 border-sy-ink bg-white p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display text-sm font-extrabold text-sy-ink">
                        {b.title}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full border border-sy-ink bg-sy-mango px-2 py-0.5 font-display text-[10px] font-extrabold">
                          {b.status}
                        </span>
                        {b.status !== "COMPLETED" ? (
                          <button
                            type="button"
                            onClick={() => void handleCloseBattle(b.id)}
                            className="sy-ticket-btn bg-sy-hibiscus px-2 py-0.5 font-display text-[10px] font-extrabold text-white"
                          >
                            Close Now
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {b.teams.map((t) => (
                        <span
                          key={t.id}
                          className="rounded-lg border border-sy-ink bg-sy-cream px-2 py-1 font-bold tabular-nums"
                        >
                          {t.teamName}: {t.totalXp} km ({t.participantCount} riders)
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </TicketCard>
          </div>
        ) : null}

        {/* TAB 4: USERS & ROLE MANAGER */}
        {tab === "users" ? (
          <div className="grid gap-6 lg:grid-cols-3">
            <TicketCard
              stationCode="ROSTER"
              routeLabel="Directory Search"
              tone="teal"
              className="lg:col-span-2"
            >
              <div className="mb-3 flex gap-2">
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, email, or train alias..."
                  className="sy-input bg-white"
                />
                <button
                  type="button"
                  onClick={() => void loadUsersTab(userSearch)}
                  className="sy-ticket-btn bg-sy-mango px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
                >
                  Search
                </button>
              </div>
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-sy-ink p-2.5 text-xs ${
                      selectedUserId === u.id ? "bg-sy-mango" : "bg-sy-cream"
                    }`}
                  >
                    <div>
                      <p className="font-display font-extrabold text-sy-ink">
                        {u.name} ({u.role}) • {u.email}
                      </p>
                      <p className="font-semibold text-sy-ink/75">
                        {u.campusCode ?? "No campus"} • {u.sectionCode ?? "No section"} • Assigned:{" "}
                        {u.assignedSectionIds.length} sections
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      {u.isLocked || !u.emailVerified ? (
                        <button
                          type="button"
                          onClick={() => void handleUnlockUser(u.id)}
                          className="sy-ticket-btn bg-sy-hibiscus px-2 py-1 font-display text-[11px] font-extrabold text-white"
                        >
                          Unlock/Verify
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedUserId(u.id);
                          setEditRole(u.role);
                          setEditAssignedSections(u.assignedSectionIds);
                        }}
                        className="sy-ticket-btn bg-white px-2.5 py-1 font-display text-[11px] font-extrabold text-sy-ink"
                      >
                        Manage
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </TicketCard>

            <TicketCard stationCode="RBAC" routeLabel="Role & Section Editor" tone="saffron">
              {selectedUserId ? (
                <form onSubmit={(e) => void handleSaveUser(e)} className="space-y-3">
                  <label className="block">
                    <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                      Role
                    </span>
                    <select
                      value={editRole}
                      onChange={(e) =>
                        setEditRole(e.target.value as "STUDENT" | "FACULTY" | "ADMIN")
                      }
                      className="sy-input mt-1 bg-white"
                    >
                      <option value="STUDENT">STUDENT</option>
                      <option value="FACULTY">FACULTY</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </label>

                  {editRole === "FACULTY" ? (
                    <div>
                      <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                        Assigned Faculty Sections
                      </span>
                      <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-xl border-2 border-sy-ink bg-sy-cream p-2">
                        {sections.map((sec) => {
                          const checked = editAssignedSections.includes(sec.id);
                          return (
                            <label
                              key={sec.id}
                              className="flex items-center gap-2 text-xs font-bold text-sy-ink"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setEditAssignedSections((prev) => [...prev, sec.id]);
                                  } else {
                                    setEditAssignedSections((prev) =>
                                      prev.filter((id) => id !== sec.id),
                                    );
                                  }
                                }}
                              />
                              {sec.campusCode} • {sec.code}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <label className="block">
                    <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                      Audit Reason
                    </span>
                    <input
                      required
                      value={userReason}
                      onChange={(e) => setUserReason(e.target.value)}
                      className="sy-input mt-1 bg-white"
                    />
                  </label>
                  <button
                    type="submit"
                    className="sy-ticket-btn w-full bg-sy-teal px-4 py-2 font-display text-xs font-extrabold text-white"
                  >
                    Save Permissions
                  </button>
                </form>
              ) : (
                <p className="text-xs font-semibold text-sy-ink/75">
                  Select any user from the directory to update role or assigned faculty sections.
                </p>
              )}
            </TicketCard>
          </div>
        ) : null}

        {/* TAB 5: AUDIT LOG & XP SPIKE QUEUE */}
        {tab === "audit" ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <TicketCard
              stationCode="SPIKES"
              routeLabel="XP Spike & Anti-Gaming Queue"
              tone="hibiscus"
              stub={
                <button
                  type="button"
                  onClick={() => void handleRunSpikeScan()}
                  className="sy-ticket-btn bg-sy-mango px-4 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                >
                  Run Anomaly &amp; XP Spike Scan
                </button>
              }
            >
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {flags.map((f) => (
                  <div
                    key={f.id}
                    className="rounded-xl border-2 border-sy-ink bg-sy-cream p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-display font-extrabold text-sy-ink">
                      <span>
                        {f.flagType} ({f.severity}){f.zScore !== null ? ` • z=${f.zScore}` : ""}
                      </span>
                      <span className="rounded-full border border-sy-ink bg-white px-2 py-0.5 text-[10px]">
                        {f.status}
                      </span>
                    </div>
                    <p className="mt-1 font-semibold text-sy-ink/80">{f.summary}</p>
                    {f.status === "OPEN" ? (
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleResolveFlag(f.id, "REVIEWED")}
                          className="sy-ticket-btn bg-sy-teal px-2.5 py-1 font-display text-[11px] font-extrabold text-white"
                        >
                          Mark Reviewed
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolveFlag(f.id, "DISMISSED")}
                          className="sy-ticket-btn bg-white px-2.5 py-1 font-display text-[11px] font-extrabold text-sy-ink"
                        >
                          Dismiss
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </TicketCard>

            <TicketCard stationCode="LEDGER" routeLabel="System AuditLog Viewer" tone="mango">
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {auditLogs.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-xl border-2 border-sy-ink bg-white p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap justify-between font-display font-extrabold text-sy-ink">
                      <span>{l.action}</span>
                      <span className="tabular-nums">{new Date(l.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="font-semibold text-sy-ink/75">
                      {l.entityType}:{l.entityId} • Actor: {l.actor?.name ?? "System"}
                    </p>
                    {l.reason ? <p className="mt-0.5 text-sy-ink/90">{l.reason}</p> : null}
                  </div>
                ))}
              </div>
            </TicketCard>
          </div>
        ) : null}

        {/* TAB 6: SYSTEM HEALTH */}
        {tab === "health" && health ? (
          <TicketCard
            stationCode="SIGNAL"
            routeLabel="Infrastructure, Probes & Materialized View Cache"
            tone="teal"
            stub={
              <button
                type="button"
                onClick={() => void handleRefreshMv()}
                className="sy-ticket-btn bg-sy-saffron px-4 py-1.5 font-display text-xs font-extrabold text-sy-ink"
              >
                Refresh Materialized Views &amp; Clear Cache
              </button>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border-2 border-sy-ink bg-sy-cream p-3">
                <p className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
                  Postgres Probe
                </p>
                <p className="mt-1 font-display text-xl font-extrabold text-sy-ink tabular-nums">
                  {health.postgres.status.toUpperCase()} ({health.postgres.latencyMs}ms)
                </p>
              </div>
              <div className="rounded-xl border-2 border-sy-ink bg-sy-cream p-3">
                <p className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
                  Redis Probe
                </p>
                <p className="mt-1 font-display text-xl font-extrabold text-sy-ink tabular-nums">
                  {health.redis.status.toUpperCase()} ({health.redis.latencyMs}ms)
                </p>
              </div>
              <div className="rounded-xl border-2 border-sy-ink bg-sy-cream p-3">
                <p className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
                  API Uptime / RSS
                </p>
                <p className="mt-1 font-display text-xl font-extrabold text-sy-ink tabular-nums">
                  {health.uptimeSeconds}s • {health.memoryRssMb} MB
                </p>
              </div>
              <div className="rounded-xl border-2 border-sy-ink bg-sy-cream p-3">
                <p className="font-display text-xs font-extrabold uppercase text-sy-ink/70">
                  Last MV Refresh
                </p>
                <p className="mt-1 font-display text-sm font-extrabold text-sy-ink tabular-nums">
                  {health.lastMaterializedViewRefreshAt
                    ? new Date(health.lastMaterializedViewRefreshAt).toLocaleString()
                    : "Not refreshed yet"}
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {Object.entries(health.counts).map(([k, val]) => (
                <div key={k} className="rounded-xl border-2 border-sy-ink bg-white p-3">
                  <p className="font-display text-[11px] font-extrabold uppercase text-sy-ink/70">
                    {k}
                  </p>
                  <p className="font-display text-xl font-extrabold text-sy-ink tabular-nums">
                    {val}
                  </p>
                </div>
              ))}
            </div>
          </TicketCard>
        ) : null}
      </div>
    </StationScene>
  );
}
