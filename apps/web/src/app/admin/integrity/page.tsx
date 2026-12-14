"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

interface IntegrityFlagItem {
  id: string;
  flagType: string;
  severity: string;
  status: string;
  similarityScore: number | null;
  zScore: number | null;
  summary: string;
  createdAt: string;
  user: { id: string; name: string; email: string; displayAlias: string } | null;
}

interface AuditLogItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  createdAt: string;
}

interface PendingCodingItem {
  id: string;
  platform: string;
  externalProblemId: string;
  problemTitle: string;
  difficulty: string;
  user: { name: string; email: string };
}

export default function AdminIntegrityAuditPage(): JSX.Element {
  const [flags, setFlags] = useState<IntegrityFlagItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [pendingCoding, setPendingCoding] = useState<PendingCodingItem[]>([]);
  const [voidEventId, setVoidEventId] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [noteByFlag, setNoteByFlag] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    const res = await apiFetch<{
      flags: IntegrityFlagItem[];
      auditLogs: AuditLogItem[];
      pendingCoding: PendingCodingItem[];
    }>("/admin/integrity/queue");
    setFlags(res.flags);
    setAuditLogs(res.auditLogs);
    setPendingCoding(res.pendingCoding);
  }, []);

  useEffect(() => {
    void loadQueue().catch((err: unknown) => {
      setError(
        err instanceof Error
          ? err.message
          : "Faculty or Admin access is required to view the Integrity Audit Queue.",
      );
    });
  }, [loadQueue]);

  async function runAnomalyScan(): Promise<void> {
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{
        clusters: { clustersDetected: number };
        spikes: { spikesDetected: number };
      }>("/admin/integrity/scan", { method: "POST" });
      setNotice(
        `Scan completed: ${res.clusters.clustersDetected} answer-sharing clusters, ${res.spikes.spikesDetected} XP spikes detected.`,
      );
      await loadQueue();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Scan failed.");
    }
  }

  async function resolveFlag(flagId: string, status: "REVIEWED" | "DISMISSED"): Promise<void> {
    setNotice(null);
    setError(null);
    const note = noteByFlag[flagId]?.trim() || "Reviewed by faculty moderator.";
    try {
      await apiFetch(`/admin/integrity/flags/${flagId}/resolve`, {
        method: "POST",
        body: JSON.stringify({ status, resolutionNote: note }),
      });
      await loadQueue();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not resolve flag.");
    }
  }

  async function approveCoding(id: string): Promise<void> {
    setNotice(null);
    await apiFetch(`/faculty/coding-submissions/${id}/approve`, { method: "POST" });
    setNotice("Coding submission verified manually and credited.");
    await loadQueue();
  }

  async function handleVoidXp(e: FormEvent): Promise<void> {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      await apiFetch(`/faculty/xp-events/${voidEventId.trim()}/void`, {
        method: "POST",
        body: JSON.stringify({ voidReason: voidReason.trim() }),
      });
      setNotice(
        `XP Event '${voidEventId.trim()}' voided with logged audit trail & neutral notice.`,
      );
      setVoidEventId("");
      setVoidReason("");
      await loadQueue();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not void XP event.");
    }
  }

  return (
    <StationScene stationBanner="Signal Control • Anti-Gaming & Faculty Override">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-sy-ink">
              Integrity Audit &amp; Override Console
            </h1>
            <p className="text-sm font-medium text-sy-ink/75">
              Review quiz spam, n-gram similarity alerts, sharing clusters, XP z-score spikes, and
              void illegitimate entries safely.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void runAnomalyScan()}
              className="sy-ticket-btn bg-sy-mango px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
            >
              Run Cluster + Spike Scan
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
          <div className="rounded-2xl border-2 border-sy-ink bg-sy-teal/20 p-3 font-display text-sm font-extrabold text-sy-ink">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="rounded-2xl border-2 border-sy-ink bg-sy-hibiscus/15 p-3 font-display text-sm font-extrabold text-sy-hibiscus">
            {error}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-2">
          <TicketCard stationCode="OVERRIDE" routeLabel="Faculty XP Void Override" tone="hibiscus">
            <form onSubmit={(e) => void handleVoidXp(e)} className="space-y-3">
              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  XP Event ID
                </span>
                <input
                  required
                  value={voidEventId}
                  onChange={(e) => setVoidEventId(e.target.value)}
                  placeholder="cm..."
                  className="sy-input mt-1 bg-white"
                />
              </label>
              <label className="block">
                <span className="font-display text-xs font-extrabold uppercase text-sy-ink">
                  Mandatory Reason (Logged in AuditLog &amp; Neutral Student Notice)
                </span>
                <textarea
                  required
                  rows={2}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Verified duplicate submission cluster under review."
                  className="sy-input mt-1 bg-white"
                />
              </label>
              <button
                type="submit"
                className="sy-ticket-btn bg-sy-hibiscus px-4 py-2 font-display text-xs font-extrabold text-white"
              >
                Void XP Event (Preserves Ledger Row)
              </button>
            </form>
          </TicketCard>

          <TicketCard
            stationCode={`${pendingCoding.length} QUEUED`}
            routeLabel="Fallback Manual Coding Verification"
            tone="sky"
          >
            {pendingCoding.length === 0 ? (
              <p className="font-display text-sm font-bold text-sy-ink/75">
                No fallback manual coding submissions pending approval.
              </p>
            ) : (
              <ul className="space-y-2">
                {pendingCoding.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-sy-ink bg-white p-3"
                  >
                    <div>
                      <p className="font-display text-xs font-extrabold text-sy-ink">
                        {item.platform}: {item.problemTitle} ({item.difficulty})
                      </p>
                      <p className="text-xs text-sy-ink/70">
                        {item.user.name} ({item.user.email})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void approveCoding(item.id)}
                      className="sy-ticket-btn bg-sy-teal px-3 py-1 font-display text-xs font-extrabold text-white"
                    >
                      Approve &amp; Award
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </TicketCard>
        </div>

        <TicketCard
          stationCode={`${flags.length} FLAGS`}
          routeLabel="Integrity Alert Queue"
          tone="saffron"
        >
          {flags.length === 0 ? (
            <p className="font-display text-sm font-bold text-sy-ink/75">
              Zero integrity alerts flagged yet.
            </p>
          ) : (
            <div className="space-y-3">
              {flags.map((flag) => (
                <div key={flag.id} className="rounded-2xl border-2 border-sy-ink bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-sy-ink bg-sy-mango px-2.5 py-0.5 font-display text-[11px] font-extrabold text-sy-ink">
                        {flag.flagType}
                      </span>
                      <span className="rounded-full border border-sy-ink bg-sy-cream px-2 py-0.5 font-display text-[11px] font-extrabold text-sy-ink">
                        {flag.severity} • {flag.status}
                      </span>
                      {flag.similarityScore !== null ? (
                        <span className="text-xs font-extrabold text-sy-hibiscus">
                          Similarity: {Math.round(flag.similarityScore * 100)}%
                        </span>
                      ) : null}
                      {flag.zScore !== null ? (
                        <span className="text-xs font-extrabold text-sy-hibiscus">
                          z={flag.zScore}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-xs font-bold text-sy-ink/70">
                      {flag.user ? `${flag.user.name} (${flag.user.email})` : "Cluster"}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-medium text-sy-ink">{flag.summary}</p>
                  {flag.status === "OPEN" ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <input
                        value={noteByFlag[flag.id] ?? ""}
                        onChange={(e) =>
                          setNoteByFlag((prev) => ({ ...prev, [flag.id]: e.target.value }))
                        }
                        placeholder="Moderator resolution note..."
                        className="sy-input max-w-xs bg-sy-cream text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void resolveFlag(flag.id, "REVIEWED")}
                        className="sy-ticket-btn bg-sy-teal px-3 py-1 font-display text-xs font-extrabold text-white"
                      >
                        Mark Reviewed
                      </button>
                      <button
                        type="button"
                        onClick={() => void resolveFlag(flag.id, "DISMISSED")}
                        className="sy-ticket-btn bg-white px-3 py-1 font-display text-xs font-extrabold text-sy-ink"
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </TicketCard>

        <TicketCard
          stationCode={`${auditLogs.length} LOGS`}
          routeLabel="Immutable Audit Log Feed"
          tone="teal"
        >
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sy-ink/20 bg-white px-3 py-2 text-xs"
              >
                <span className="font-display font-extrabold text-sy-ink">
                  [{log.action}] {log.entityType}:{log.entityId}
                </span>
                <span className="text-sy-ink/75">{log.reason ?? "Recorded"}</span>
              </div>
            ))}
          </div>
        </TicketCard>
      </div>
    </StationScene>
  );
}
