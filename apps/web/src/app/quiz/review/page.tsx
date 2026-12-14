"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch, type ApiClientError } from "@/lib/apiClient";

type ExplanationLang = "en" | "hi" | "hinglish";

interface WrongAnswerEntry {
  answerId: string;
  questionId: string;
  selectedIndex: number;
  correctOptionIndex: number;
  answeredAt: string;
  prompt: string;
  options: string[];
  topicTitle: string;
  stationCode: string;
  explanations: { en: string; hi: string; hinglish: string };
}

interface RevisionItemEntry {
  id: string;
  questionId: string;
  box: number;
  intervalDays: number;
  nextReviewAt: string;
  isDue: boolean;
  prompt: string;
  options: string[];
  topicTitle: string;
  stationCode: string;
  explanations: { en: string; hi: string; hinglish: string };
}

export default function QuizReviewPage(): JSX.Element {
  const router = useRouter();
  const [wrongAnswers, setWrongAnswers] = useState<WrongAnswerEntry[]>([]);
  const [revisionQueue, setRevisionQueue] = useState<RevisionItemEntry[]>([]);
  const [lang, setLang] = useState<ExplanationLang>("en");
  const [practiceFeedback, setPracticeFeedback] = useState<
    Record<string, { isCorrect: boolean; intervalDays: number }>
  >({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiFetch<{
      wrongAnswers: WrongAnswerEntry[];
      revisionQueue: RevisionItemEntry[];
    }>("/quiz/review")
      .then((res) => {
        if (!cancelled) {
          setWrongAnswers(res.wrongAnswers);
          setRevisionQueue(res.revisionQueue);
        }
      })
      .catch((err: unknown) => {
        const apiErr = err as Partial<ApiClientError>;
        if (apiErr.status === 401) {
          router.replace("/login");
          return;
        }
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Unable to load review queue.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handlePractice(questionId: string, selectedIndex: number): Promise<void> {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        isCorrect: boolean;
        box: number;
        intervalDays: number;
        nextReviewAt: string;
      }>(`/quiz/review/${encodeURIComponent(questionId)}/practice`, {
        method: "POST",
        body: JSON.stringify({ selectedIndex }),
      });
      setPracticeFeedback((prev) => ({
        ...prev,
        [questionId]: { isCorrect: res.isCorrect, intervalDays: res.intervalDays },
      }));
      setRevisionQueue((prev) =>
        prev.map((item) =>
          item.questionId === questionId
            ? {
                ...item,
                box: res.box,
                intervalDays: res.intervalDays,
                nextReviewAt: res.nextReviewAt,
                isDue: false,
              }
            : item,
        ),
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to submit practice check.");
    }
  }

  return (
    <StationScene stationBanner="MSOT JUNCTION • SPACED REPETITION DEPOT">
      <TicketCard
        stationCode="QZ-REV"
        routeLabel="Wrong Answers & Revise Later Queue"
        tone="sky"
        className="shadow-ticket-lg"
        stub={
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-bold">
            <Link href="/quiz" className="text-sy-ink underline decoration-2 underline-offset-4">
              Back to Daily Quiz
            </Link>
            <Link href="/" className="text-sy-teal underline decoration-2 underline-offset-4">
              Station Lobby
            </Link>
          </div>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-sy-ink">
              Revise Later &amp; Missed Stations
            </h1>
            <p className="text-sm font-semibold text-sy-ink/75">
              Learning first — practice missed questions using spaced repetition intervals.
            </p>
          </div>

          <div className="flex items-center gap-1">
            {(
              [
                { id: "en", label: "English" },
                { id: "hi", label: "Hindi" },
                { id: "hinglish", label: "Hinglish" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLang(opt.id)}
                className={`rounded-lg border-2 border-sy-ink px-2.5 py-1 font-display text-xs font-extrabold ${
                  lang === opt.id ? "bg-sy-mango" : "bg-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-xl border-2 border-sy-ink bg-sy-hibiscus/15 p-3 text-sm font-bold"
          >
            {errorMsg}
          </div>
        ) : null}

        {loading ? (
          <p className="mt-6 font-display text-base font-bold">Loading revision depot...</p>
        ) : (
          <div className="mt-6 space-y-6">
            <section>
              <h2 className="font-display text-lg font-extrabold text-sy-ink">
                Revise Later Queue ({revisionQueue.length})
              </h2>
              {revisionQueue.length === 0 ? (
                <p className="mt-2 text-sm font-semibold text-sy-ink/70">
                  No stations queued yet. Miss a question or click &ldquo;Save to Revise
                  Later&rdquo; during your Daily Quiz to add cards here.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {revisionQueue.map((item) => {
                    const result = practiceFeedback[item.questionId];
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border-2 border-sy-ink bg-sy-cream/50 p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
                          <span>
                            {item.stationCode} • {item.topicTitle}
                          </span>
                          <span className="rounded-full border border-sy-ink bg-sy-mango px-2.5 py-0.5 tabular-nums">
                            Box {item.box} • Next in {item.intervalDays}d
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-bold text-sy-ink">{item.prompt}</p>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          {item.options.map((opt, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => void handlePractice(item.questionId, idx)}
                              className="rounded-lg border-2 border-sy-ink bg-white px-3 py-2 text-left text-xs font-bold hover:bg-sy-mango/40"
                            >
                              {String.fromCharCode(65 + idx)}. {opt}
                            </button>
                          ))}
                        </div>
                        {result ? (
                          <p className="mt-2 text-xs font-extrabold text-sy-ink">
                            {result.isCorrect
                              ? `Spot on! Scheduled next review in ${result.intervalDays} day(s).`
                              : "Reset to Box 1 (1 day) for another review."}{" "}
                            {item.explanations[lang]}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section>
              <h2 className="font-display text-lg font-extrabold text-sy-ink">
                Recent Wrong Answers ({wrongAnswers.length})
              </h2>
              {wrongAnswers.length === 0 ? (
                <p className="mt-2 text-sm font-semibold text-sy-ink/70">
                  No missed questions recorded yet.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {wrongAnswers.map((wa) => (
                    <div
                      key={wa.answerId}
                      className="rounded-xl border-2 border-sy-ink bg-white p-4"
                    >
                      <p className="text-xs font-extrabold text-sy-ink/70">
                        {wa.stationCode} • {wa.topicTitle}
                      </p>
                      <p className="mt-1 text-sm font-bold text-sy-ink">{wa.prompt}</p>
                      <p className="mt-1 text-xs font-bold text-sy-teal">
                        Correct answer: {wa.options[wa.correctOptionIndex]}
                      </p>
                      <p className="mt-2 text-xs font-semibold text-sy-ink/85">
                        {wa.explanations[lang]}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </TicketCard>
    </StationScene>
  );
}
