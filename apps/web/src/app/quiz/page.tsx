"use client";

import type { SanitizedQuizQuestion } from "@studyyatra/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch, type ApiClientError } from "@/lib/apiClient";

interface CourseItem {
  id: string;
  code: string;
  title: string;
  routeName: string;
  routeColor: string;
}

type ExplanationLang = "en" | "hi" | "hinglish";

interface AnswerFeedback {
  questionId: string;
  isCorrect: boolean;
  correctOptionIndex: number;
  explanations: { en: string; hi: string; hinglish: string };
  completed: boolean;
  nextQuestion: SanitizedQuizQuestion | null;
  summary?: {
    correctCount: number;
    totalQuestions: number;
    xpAwarded: number;
    xpReason: string;
  };
}

export default function DailyQuizPage(): JSX.Element {
  const router = useRouter();
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [currentQuestion, setCurrentQuestion] = useState<SanitizedQuizQuestion | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [explanationLang, setExplanationLang] = useState<ExplanationLang>("en");
  const [alreadyCompletedSummary, setAlreadyCompletedSummary] = useState<{
    correctCount: number;
    totalQuestions: number;
    xpAwarded?: number;
  } | null>(null);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const questionShownAtRef = useRef<number>(Date.now());
  const copyPasteRef = useRef<boolean>(false);

  useEffect(() => {
    let cancelled = false;

    async function load(): Promise<void> {
      try {
        const [courseRes, currentRes] = await Promise.all([
          apiFetch<{ courses: CourseItem[] }>("/quiz/courses"),
          apiFetch<{
            started: boolean;
            completed: boolean;
            attemptId?: string;
            totalQuestions?: number;
            correctCount?: number;
            currentQuestion?: SanitizedQuizQuestion;
          }>("/quiz/daily/current"),
        ]);

        if (cancelled) return;
        setCourses(courseRes.courses);
        if (courseRes.courses[0]) {
          setSelectedCourseId(courseRes.courses[0].id);
        }

        if (currentRes.started && currentRes.completed) {
          setAlreadyCompletedSummary({
            correctCount: currentRes.correctCount ?? 0,
            totalQuestions: currentRes.totalQuestions ?? 0,
          });
        } else if (currentRes.started && currentRes.attemptId && currentRes.currentQuestion) {
          setAttemptId(currentRes.attemptId);
          setTotalQuestions(currentRes.totalQuestions ?? 0);
          setCurrentQuestion(currentRes.currentQuestion);
          questionShownAtRef.current = Date.now();
          copyPasteRef.current = false;
        }
      } catch (err: unknown) {
        const apiErr = err as Partial<ApiClientError>;
        if (apiErr.status === 401) {
          router.replace("/login");
          return;
        }
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Unable to load Daily Quiz.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleStartQuiz(): Promise<void> {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        attemptId: string;
        totalQuestions: number;
        completed: boolean;
        currentQuestion: SanitizedQuizQuestion | null;
      }>("/quiz/daily/start", {
        method: "POST",
        body: JSON.stringify(selectedCourseId ? { courseId: selectedCourseId } : {}),
      });
      setAttemptId(res.attemptId);
      setTotalQuestions(res.totalQuestions);
      setCurrentQuestion(res.currentQuestion);
      setSelectedOption(null);
      setFeedback(null);
      questionShownAtRef.current = Date.now();
      copyPasteRef.current = false;
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to start Daily Quiz.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitAnswer(): Promise<void> {
    if (!attemptId || !currentQuestion || selectedOption === null) return;
    setErrorMsg(null);
    setSubmitting(true);

    const responseTimeMs = Math.max(0, Date.now() - questionShownAtRef.current);
    try {
      const res = await apiFetch<Omit<AnswerFeedback, "questionId">>(
        `/quiz/daily/${encodeURIComponent(attemptId)}/answer`,
        {
          method: "POST",
          body: JSON.stringify({
            questionId: currentQuestion.id,
            selectedIndex: selectedOption,
            responseTimeMs,
            copyPasteDetected: copyPasteRef.current,
          }),
        },
      );
      setFeedback({ ...res, questionId: currentQuestion.id });
      if (res.completed && res.summary) {
        setAlreadyCompletedSummary({
          correctCount: res.summary.correctCount,
          totalQuestions: res.summary.totalQuestions,
          xpAwarded: res.summary.xpAwarded,
        });
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to submit answer.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleNextQuestion(): void {
    if (!feedback?.nextQuestion) return;
    setCurrentQuestion(feedback.nextQuestion);
    setSelectedOption(null);
    setFeedback(null);
    questionShownAtRef.current = Date.now();
    copyPasteRef.current = false;
  }

  async function handleBookmarkReviseLater(questionId: string): Promise<void> {
    try {
      await apiFetch(`/quiz/review/${encodeURIComponent(questionId)}/bookmark`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setBookmarkedIds((prev) => new Set(prev).add(questionId));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not add to Revise Later.");
    }
  }

  if (loading) {
    return (
      <StationScene stationBanner="MSOT JUNCTION • DAILY QUIZ PLATFORM">
        <TicketCard stationCode="QZ-DAILY" routeLabel="Daily Syllabus Express">
          <p className="font-display text-base font-bold">Loading today&apos;s quiz pass...</p>
        </TicketCard>
      </StationScene>
    );
  }

  return (
    <StationScene stationBanner="MSOT JUNCTION • DAILY QUIZ PLATFORM">
      <TicketCard
        stationCode="QZ-DAILY"
        routeLabel="Daily Syllabus Quiz (15 + 5/correct km)"
        tone="saffron"
        className="shadow-ticket-lg"
        stub={
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-bold">
            <Link href="/" className="text-sy-ink underline decoration-2 underline-offset-4">
              Station Lobby
            </Link>
            <Link
              href="/quiz/review"
              className="text-sy-teal underline decoration-2 underline-offset-4"
            >
              Wrong Answers &amp; Revise Later Queue
            </Link>
          </div>
        }
      >
        {errorMsg ? (
          <div
            role="alert"
            className="mb-4 rounded-xl border-2 border-sy-ink bg-sy-hibiscus/15 px-4 py-3 text-sm font-bold text-sy-ink"
          >
            {errorMsg}
          </div>
        ) : null}

        {alreadyCompletedSummary && !feedback ? (
          <div className="space-y-4">
            <h1 className="font-display text-2xl font-extrabold text-sy-ink">
              Today&apos;s Daily Quiz Complete!
            </h1>
            <p className="text-sm font-semibold text-sy-ink/80">
              You scored{" "}
              <strong className="tabular-nums">
                {alreadyCompletedSummary.correctCount} / {alreadyCompletedSummary.totalQuestions}
              </strong>{" "}
              on today&apos;s boarding pass. Daily Quiz XP is awarded once per day.
            </p>
            <Link
              href="/quiz/review"
              className="sy-ticket-btn inline-block bg-sy-sky px-5 py-2.5 font-display text-sm font-extrabold text-sy-ink"
            >
              Open Wrong-Answer &amp; Revise Later Queue
            </Link>
          </div>
        ) : !currentQuestion ? (
          <div className="space-y-5">
            <div>
              <h1 className="font-display text-2xl font-extrabold text-sy-ink">
                Daily Syllabus Express
              </h1>
              <p className="mt-1 text-sm font-semibold text-sy-ink/75">
                3–5 faculty-approved questions from this week&apos;s topics. Earn 15 km for
                completing plus 5 km per correct answer (once per day).
              </p>
            </div>

            <div>
              <label htmlFor="quiz-course" className="block text-sm font-extrabold text-sy-ink">
                Choose Route (Subject)
              </label>
              <select
                id="quiz-course"
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3.5 py-2.5 text-sm font-bold text-sy-ink"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.routeName} — {c.title} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleStartQuiz()}
              className="sy-ticket-btn w-full bg-sy-mango px-5 py-3 font-display text-base font-extrabold text-sy-ink disabled:opacity-60"
            >
              {submitting ? "Preparing Questions..." : "Start Daily Quiz"}
            </button>
          </div>
        ) : (
          <div
            onPaste={() => {
              copyPasteRef.current = true;
            }}
            className="space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full border-2 border-sy-ink bg-sy-sky px-3 py-0.5 font-display text-xs font-extrabold tabular-nums">
                Question {currentQuestion.index + 1} of {totalQuestions}
              </span>
              <div className="flex items-center gap-2">
                <span className="rounded-full border-2 border-sy-ink bg-sy-cream px-2.5 py-0.5 font-display text-xs font-extrabold">
                  {currentQuestion.stationCode}
                </span>
                <span className="rounded-full border-2 border-sy-ink bg-sy-mango px-2.5 py-0.5 font-display text-xs font-extrabold">
                  {currentQuestion.difficulty}
                </span>
              </div>
            </div>

            <p className="text-xs font-bold uppercase tracking-wider text-sy-ink/65">
              Station: {currentQuestion.topicTitle}
            </p>
            <h2 className="font-display text-xl font-extrabold text-sy-ink">
              {currentQuestion.prompt}
            </h2>

            <div className="space-y-2.5">
              {currentQuestion.options.map((opt, idx) => {
                const isSelected = selectedOption === idx;
                const isAnswer = feedback?.correctOptionIndex === idx;
                let bg = "bg-white hover:bg-sy-cream/60";
                if (feedback) {
                  if (isAnswer) {
                    bg = "bg-sy-teal/20";
                  } else if (isSelected && !feedback.isCorrect) {
                    bg = "bg-sy-hibiscus/20";
                  }
                } else if (isSelected) {
                  bg = "bg-sy-mango/60";
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={feedback !== null}
                    onClick={() => setSelectedOption(idx)}
                    className={`flex w-full items-center gap-3 rounded-xl border-[2.5px] border-sy-ink px-4 py-3 text-left text-sm font-bold text-sy-ink transition ${bg}`}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-sy-ink bg-sy-cream font-display text-xs font-extrabold">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>

            {!feedback ? (
              <button
                type="button"
                disabled={selectedOption === null || submitting}
                onClick={() => void handleSubmitAnswer()}
                className="sy-ticket-btn w-full bg-sy-mango px-5 py-3 font-display text-base font-extrabold text-sy-ink disabled:opacity-50"
              >
                {submitting ? "Checking..." : "Submit Answer"}
              </button>
            ) : (
              <div className="space-y-4 rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`rounded-full border-2 border-sy-ink px-3 py-0.5 font-display text-xs font-extrabold ${
                      feedback.isCorrect ? "bg-sy-teal text-white" : "bg-sy-hibiscus text-white"
                    }`}
                  >
                    {feedback.isCorrect ? "Correct!" : "Added to Revise Later"}
                  </span>

                  <div
                    className="flex items-center gap-1"
                    role="group"
                    aria-label="Explanation language"
                  >
                    {(
                      [
                        { id: "en", label: "English" },
                        { id: "hi", label: "Hindi" },
                        { id: "hinglish", label: "Hinglish" },
                      ] as const
                    ).map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => setExplanationLang(lang.id)}
                        className={`rounded-lg border-2 border-sy-ink px-2.5 py-1 font-display text-xs font-extrabold ${
                          explanationLang === lang.id ? "bg-sy-mango" : "bg-white"
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="text-sm font-semibold text-sy-ink">
                  {feedback.explanations[explanationLang]}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={bookmarkedIds.has(feedback.questionId)}
                    onClick={() => void handleBookmarkReviseLater(feedback.questionId)}
                    className="rounded-xl border-2 border-sy-ink bg-white px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink disabled:opacity-50"
                  >
                    {bookmarkedIds.has(feedback.questionId)
                      ? "Saved in Revise Later"
                      : "Save to Revise Later"}
                  </button>

                  {feedback.completed && feedback.summary ? (
                    <div className="rounded-xl border-2 border-sy-ink bg-sy-mango px-4 py-2 font-display text-sm font-extrabold text-sy-ink tabular-nums">
                      Score {feedback.summary.correctCount}/{feedback.summary.totalQuestions} • +
                      {feedback.summary.xpAwarded} km Earned!
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleNextQuestion}
                      className="sy-ticket-btn bg-sy-teal px-5 py-2 font-display text-sm font-extrabold text-white"
                    >
                      Next Station
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </TicketCard>
    </StationScene>
  );
}
