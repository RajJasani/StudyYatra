"use client";

import type { AuthUser, Difficulty, QuestionLanguage } from "@studyyatra/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch, type ApiClientError } from "@/lib/apiClient";

interface CourseWithTopics {
  id: string;
  code: string;
  title: string;
  topics: { id: string; weekNumber: number; stationCode: string; title: string }[];
}

interface DraftQuestion {
  id: string;
  difficulty: Difficulty;
  language: QuestionLanguage;
  prompt: string;
  optionsJson: string[];
  correctOptionIndex: number;
  explanation: string;
  source: "MANUAL" | "AI";
  topic: {
    weekNumber: number;
    stationCode: string;
    title: string;
    course: { code: string; title: string };
  };
}

interface ReviewMetrics {
  totalReviewedAi: number;
  approvedWithoutEdits: number;
  approvedWithEdits: number;
  rejectedAi: number;
  acceptanceWithoutEditsRate: number;
}

export default function FacultyQuestionsPage(): JSX.Element {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [courses, setCourses] = useState<CourseWithTopics[]>([]);
  const [drafts, setDrafts] = useState<DraftQuestion[]>([]);
  const [metrics, setMetrics] = useState<ReviewMetrics | null>(null);
  const [csvTemplate, setCsvTemplate] = useState("");
  const [uploadFormat, setUploadFormat] = useState<"csv" | "json">("csv");
  const [uploadContent, setUploadContent] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [optionsCsv, setOptionsCsv] = useState("Option A, Option B, Option C, Option D");
  const [correctIndex, setCorrectIndex] = useState(0);
  const [explanation, setExplanation] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function refreshQueue(): Promise<void> {
    const queue = await apiFetch<{ draftQuestions: DraftQuestion[]; metrics: ReviewMetrics }>(
      "/faculty/questions/review-queue",
    );
    setDrafts(queue.draftQuestions);
    setMetrics(queue.metrics);
  }

  useEffect(() => {
    let cancelled = false;
    async function init(): Promise<void> {
      try {
        const me = await apiFetch<{ user: AuthUser }>("/me");
        if (cancelled) return;
        setUser(me.user);
        if (me.user.role === "STUDENT") {
          setLoading(false);
          return;
        }

        const [coursesRes, templateRes, queueRes] = await Promise.all([
          apiFetch<{ courses: CourseWithTopics[] }>("/faculty/courses"),
          apiFetch<{ csvTemplate: string }>("/faculty/questions/template"),
          apiFetch<{ draftQuestions: DraftQuestion[]; metrics: ReviewMetrics }>(
            "/faculty/questions/review-queue",
          ),
        ]);
        if (cancelled) return;
        setCourses(coursesRes.courses);
        setCsvTemplate(templateRes.csvTemplate);
        setDrafts(queueRes.draftQuestions);
        setMetrics(queueRes.metrics);
        const firstTopic = coursesRes.courses[0]?.topics[0];
        if (firstTopic) setSelectedTopicId(firstTopic.id);
      } catch (err: unknown) {
        const apiErr = err as Partial<ApiClientError>;
        if (apiErr.status === 401) {
          router.replace("/login");
          return;
        }
        if (!cancelled)
          setErrorMsg(err instanceof Error ? err.message : "Unable to load workshop.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleManualSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const options = optionsCsv
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    try {
      await apiFetch("/faculty/questions", {
        method: "POST",
        body: JSON.stringify({
          topicId: selectedTopicId,
          difficulty: "MEDIUM",
          language: "en",
          prompt,
          options,
          correctOptionIndex: correctIndex,
          explanation,
          publishImmediately: true,
        }),
      });
      setPrompt("");
      setExplanation("");
      setStatusMsg("Question published to the APPROVED syllabus bank.");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to create question.");
    }
  }

  async function handleUpload(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ insertedCount: number }>("/faculty/questions/upload", {
        method: "POST",
        body: JSON.stringify({
          format: uploadFormat,
          content: uploadContent,
          publishImmediately: true,
        }),
      });
      setUploadContent("");
      setStatusMsg(`Imported ${res.insertedCount} validated question(s).`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Upload failed validation.");
    }
  }

  async function handleReview(id: string, action: "APPROVE" | "REJECT"): Promise<void> {
    setErrorMsg(null);
    try {
      await apiFetch(`/faculty/questions/${encodeURIComponent(id)}/review`, {
        method: "POST",
        body: JSON.stringify(
          action === "REJECT"
            ? { action, rejectionReason: "Outside current week syllabus scope" }
            : { action },
        ),
      });
      await refreshQueue();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Review failed.");
    }
  }

  if (loading) {
    return (
      <StationScene stationBanner="MSOT JUNCTION • FACULTY WORKSHOP">
        <TicketCard stationCode="FAC-QB" routeLabel="Faculty Question Bank">
          <p className="font-display text-base font-bold">Loading question workshop...</p>
        </TicketCard>
      </StationScene>
    );
  }

  if (user?.role === "STUDENT") {
    return (
      <StationScene stationBanner="MSOT JUNCTION • FACULTY WORKSHOP">
        <TicketCard stationCode="FAC-403" routeLabel="Faculty Access Only" tone="hibiscus">
          <p className="text-sm font-bold text-sy-ink">
            Only Faculty and Admin accounts can manage question banks.
          </p>
          <Link href="/" className="mt-3 inline-block text-sm font-extrabold underline">
            Return to Station Lobby
          </Link>
        </TicketCard>
      </StationScene>
    );
  }

  const allTopics = courses.flatMap((c) =>
    c.topics.map((t) => ({ ...t, courseCode: c.code, courseTitle: c.title })),
  );

  return (
    <StationScene stationBanner="MSOT JUNCTION • FACULTY QUESTION WORKSHOP">
      <TicketCard
        stationCode="FAC-QB"
        routeLabel="Syllabus Question Bank & AI Approval Queue"
        tone="teal"
        className="shadow-ticket-lg"
        stub={
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
            <Link href="/" className="text-sy-ink underline decoration-2 underline-offset-4">
              Station Lobby
            </Link>
            {metrics ? (
              <span className="tabular-nums">
                AI Acceptance Without Edits: {metrics.acceptanceWithoutEditsRate}% (
                {metrics.approvedWithoutEdits}/{metrics.totalReviewedAi})
              </span>
            ) : null}
          </div>
        }
      >
        {statusMsg ? (
          <div
            role="status"
            className="mb-4 rounded-xl border-2 border-sy-ink bg-sy-teal/15 p-3 text-sm font-bold"
          >
            {statusMsg}
          </div>
        ) : null}
        {errorMsg ? (
          <div
            role="alert"
            className="mb-4 rounded-xl border-2 border-sy-ink bg-sy-hibiscus/15 p-3 text-sm font-bold"
          >
            {errorMsg}
          </div>
        ) : null}

        <div className="space-y-6">
          <form onSubmit={(e) => void handleManualSubmit(e)} className="space-y-3">
            <h2 className="font-display text-lg font-extrabold text-sy-ink">
              Create Manual Question
            </h2>
            <select
              value={selectedTopicId}
              onChange={(e) => setSelectedTopicId(e.target.value)}
              className="w-full rounded-xl border-2 border-sy-ink bg-sy-cream/40 px-3 py-2 text-sm font-bold"
            >
              {allTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.courseCode} W{t.weekNumber} ({t.stationCode}): {t.title}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Question prompt..."
              className="w-full rounded-xl border-2 border-sy-ink px-3 py-2 text-sm font-bold"
            />
            <input
              type="text"
              required
              value={optionsCsv}
              onChange={(e) => setOptionsCsv(e.target.value)}
              placeholder="Comma-separated options"
              className="w-full rounded-xl border-2 border-sy-ink px-3 py-2 text-sm font-bold"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="number"
                min={0}
                max={5}
                value={correctIndex}
                onChange={(e) => setCorrectIndex(Number(e.target.value))}
                className="rounded-xl border-2 border-sy-ink px-3 py-2 text-sm font-bold"
              />
              <input
                type="text"
                required
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                placeholder="Explanation..."
                className="rounded-xl border-2 border-sy-ink px-3 py-2 text-sm font-bold"
              />
            </div>
            <button
              type="submit"
              className="sy-ticket-btn bg-sy-mango px-4 py-2 font-display text-sm font-extrabold text-sy-ink"
            >
              Publish Question
            </button>
          </form>

          <form
            onSubmit={(e) => void handleUpload(e)}
            className="space-y-3 border-t-2 border-sy-ink/15 pt-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold text-sy-ink">
                Bulk Upload (CSV / JSON)
              </h2>
              {csvTemplate ? (
                <a
                  href={`data:text/csv;charset=utf-8,${encodeURIComponent(csvTemplate)}`}
                  download="studyyatra-question-template.csv"
                  className="text-xs font-extrabold text-sy-teal underline"
                >
                  Download CSV Template
                </a>
              ) : null}
            </div>
            <select
              value={uploadFormat}
              onChange={(e) => setUploadFormat(e.target.value as "csv" | "json")}
              className="rounded-xl border-2 border-sy-ink bg-sy-cream/40 px-3 py-1.5 text-sm font-bold"
            >
              <option value="csv">CSV Format</option>
              <option value="json">JSON Array Format</option>
            </select>
            <textarea
              rows={4}
              required
              value={uploadContent}
              onChange={(e) => setUploadContent(e.target.value)}
              placeholder="Paste validated CSV or JSON array here..."
              className="w-full rounded-xl border-2 border-sy-ink px-3 py-2 font-mono text-xs"
            />
            <button
              type="submit"
              className="sy-ticket-btn bg-sy-saffron px-4 py-2 font-display text-sm font-extrabold text-sy-ink"
            >
              Validate &amp; Import Bank
            </button>
          </form>

          <section className="border-t-2 border-sy-ink/15 pt-5">
            <h2 className="font-display text-lg font-extrabold text-sy-ink">
              AI &amp; Draft Approval Queue ({drafts.length})
            </h2>
            {drafts.length === 0 ? (
              <p className="mt-2 text-sm font-semibold text-sy-ink/70">
                No pending draft questions to review.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {drafts.map((q) => (
                  <div key={q.id} className="rounded-xl border-2 border-sy-ink bg-sy-cream/50 p-4">
                    <div className="flex items-center justify-between text-xs font-extrabold">
                      <span>
                        {q.topic.course.code} W{q.topic.weekNumber} • {q.source} • {q.difficulty}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-bold text-sy-ink">{q.prompt}</p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleReview(q.id, "APPROVE")}
                        className="rounded-lg border-2 border-sy-ink bg-sy-teal px-3 py-1 font-display text-xs font-extrabold text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReview(q.id, "REJECT")}
                        className="rounded-lg border-2 border-sy-ink bg-sy-hibiscus px-3 py-1 font-display text-xs font-extrabold text-white"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </TicketCard>
    </StationScene>
  );
}
