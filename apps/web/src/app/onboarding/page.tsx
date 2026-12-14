"use client";

import type { AuthUser } from "@studyyatra/shared";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch, type ApiClientError } from "@/lib/apiClient";

interface SectionItem {
  id: string;
  code: string;
  name: string;
  cohortYear: number;
}

interface CampusItem {
  id: string;
  code: string;
  name: string;
  city: string;
  sections: SectionItem[];
}

const SUGGESTED_ALIASES = [
  "Deccan Express",
  "Konkan Sprinter",
  "Shatabdi Voyager",
  "Nilgiri Railfan",
  "Mandovi Traveller",
] as const;

const TOUR_STOPS = [
  {
    code: "STOP 1",
    title: "Routes & Stations",
    body: "Each subject is a rail route and each weekly syllabus topic is a station. Every kilometre (XP) maps to a real learning action.",
  },
  {
    code: "STOP 2",
    title: "Train on Time & Chai Breaks",
    body: "Daily quizzes and study actions keep your Train on Time streak rolling. Limited Chai Break tokens protect your streak when you need rest.",
  },
  {
    code: "STOP 3",
    title: "Fair Railway Zones",
    body: "Weekly 20-student zones match similar levels. Turn on Anonymous Mode anytime to hide your real identity across every leaderboard and export.",
  },
] as const;

export default function OnboardingPage(): JSX.Element {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [campuses, setCampuses] = useState<CampusItem[]>([]);
  const [campusId, setCampusId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [displayAlias, setDisplayAlias] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadInitial(): Promise<void> {
      try {
        const [meRes, campusRes] = await Promise.all([
          apiFetch<{ user: AuthUser }>("/me"),
          apiFetch<{ campuses: CampusItem[] }>("/campuses"),
        ]);

        if (cancelled) return;

        setUser(meRes.user);
        setCampuses(campusRes.campuses);
        setDisplayAlias(meRes.user.displayAlias);
        setIsAnonymous(meRes.user.isAnonymous);

        const defaultCampus =
          campusRes.campuses.find((c) => c.id === meRes.user.campusId) ?? campusRes.campuses[0];
        if (defaultCampus) {
          setCampusId(defaultCampus.id);
          const defaultSection =
            defaultCampus.sections.find((s) => s.id === meRes.user.sectionId) ??
            defaultCampus.sections[0];
          if (defaultSection) {
            setSectionId(defaultSection.id);
          }
        }
      } catch (err: unknown) {
        const apiErr = err as Partial<ApiClientError>;
        if (apiErr.status === 401) {
          router.replace("/login");
          return;
        }
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Unable to load onboarding data.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const selectedCampus = campuses.find((c) => c.id === campusId);
  const availableSections = selectedCampus?.sections ?? [];
  const activeTour = TOUR_STOPS[tourStep] ?? TOUR_STOPS[0];
  const tourComplete = tourStep >= TOUR_STOPS.length - 1;

  function handleCampusChange(nextCampusId: string): void {
    setCampusId(nextCampusId);
    const nextCampus = campuses.find((c) => c.id === nextCampusId);
    setSectionId(nextCampus?.sections[0]?.id ?? "");
  }

  function handleSuggestAlias(): void {
    const next = SUGGESTED_ALIASES[Math.floor(Math.random() * SUGGESTED_ALIASES.length)];
    if (next) {
      setDisplayAlias(`${next} #${Math.floor(100 + Math.random() * 900)}`);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!tourComplete) {
      setTourStep((prev) => Math.min(TOUR_STOPS.length - 1, prev + 1));
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);

    try {
      await apiFetch<{ user: AuthUser }>("/onboarding", {
        method: "POST",
        body: JSON.stringify({
          campusId,
          sectionId,
          displayAlias,
          isAnonymous,
          tourCompleted: true,
        }),
      });
      router.push("/");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to complete onboarding.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <StationScene stationBanner="MSOT JUNCTION • CHECK-IN DESK">
        <TicketCard stationCode="TERM-ONBOARD" routeLabel="First-Journey Check-In">
          <p className="font-display text-base font-bold text-sy-ink">
            Preparing your platform ticket...
          </p>
        </TicketCard>
      </StationScene>
    );
  }

  return (
    <StationScene stationBanner="MSOT JUNCTION • FIRST-JOURNEY CHECK-IN">
      <TicketCard
        stationCode="TERM-ONBOARD"
        routeLabel="Passenger Onboarding"
        tone="mango"
        className="shadow-ticket-lg"
        stub={
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-sy-ink/75">
            <span>Signed in as {user?.email}</span>
            <span>Ticket Class: General (0 km)</span>
          </div>
        }
      >
        <h1 className="font-display text-2xl font-extrabold text-sy-ink md:text-3xl">
          Set Up Your StudyYatra Pass
        </h1>
        <p className="mt-1 text-sm font-semibold text-sy-ink/75">
          Select your campus & section, pick a traveller alias, and take the quick platform tour.
        </p>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-xl border-2 border-sy-ink bg-sy-hibiscus/15 px-4 py-3 text-sm font-bold text-sy-ink"
          >
            {errorMsg}
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="onboard-campus" className="block text-sm font-extrabold text-sy-ink">
                Campus
              </label>
              <select
                id="onboard-campus"
                value={campusId}
                onChange={(e) => handleCampusChange(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none"
              >
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.city})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="onboard-section" className="block text-sm font-extrabold text-sy-ink">
                Section
              </label>
              <select
                id="onboard-section"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none"
              >
                {availableSections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="onboard-alias" className="block text-sm font-extrabold text-sy-ink">
                Railway Display Alias
              </label>
              <button
                type="button"
                onClick={handleSuggestAlias}
                className="text-xs font-extrabold text-sy-teal underline decoration-2 underline-offset-2"
              >
                Suggest Railway Alias
              </button>
            </div>
            <input
              id="onboard-alias"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={displayAlias}
              onChange={(e) => setDisplayAlias(e.target.value)}
              className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3.5 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-sy-ink bg-sy-cream/60 p-3.5">
            <input
              type="checkbox"
              checked={isAnonymous}
              onChange={(e) => setIsAnonymous(e.target.checked)}
              className="mt-1 h-4 w-4 accent-sy-teal"
            />
            <span className="text-sm font-bold text-sy-ink">
              Enable Anonymous Mode on leaderboards & exports
              <span className="mt-0.5 block text-xs font-semibold text-sy-ink/75">
                Shows your Railway Display Alias instead of your real name on public boards.
              </span>
            </span>
          </label>

          {/* Short 3-Stop Platform Tour */}
          {activeTour ? (
            <div className="rounded-xl border-[2.5px] border-sy-ink bg-sy-sky/20 p-4">
              <div className="flex items-center justify-between">
                <span className="rounded-full border-2 border-sy-ink bg-white px-2.5 py-0.5 font-display text-xs font-extrabold">
                  {activeTour.code} ({tourStep + 1}/{TOUR_STOPS.length})
                </span>
                <div className="flex gap-2">
                  {tourStep > 0 ? (
                    <button
                      type="button"
                      onClick={() => setTourStep((prev) => Math.max(0, prev - 1))}
                      className="text-xs font-extrabold underline"
                    >
                      Back
                    </button>
                  ) : null}
                  {!tourComplete ? (
                    <button
                      type="button"
                      onClick={() =>
                        setTourStep((prev) => Math.min(TOUR_STOPS.length - 1, prev + 1))
                      }
                      className="rounded-lg border-2 border-sy-ink bg-sy-mango px-2.5 py-1 font-display text-xs font-extrabold"
                    >
                      Next Stop
                    </button>
                  ) : null}
                </div>
              </div>
              <h2 className="mt-2 font-display text-lg font-extrabold text-sy-ink">
                {activeTour.title}
              </h2>
              <p className="mt-1 text-sm font-semibold text-sy-ink/85">{activeTour.body}</p>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="sy-ticket-btn w-full bg-sy-teal px-5 py-3 font-display text-base font-extrabold text-white disabled:opacity-60"
          >
            {!tourComplete
              ? `Next Tour Stop (${tourStep + 1}/${TOUR_STOPS.length})`
              : submitting
                ? "Issuing Final Boarding Stamp..."
                : "Complete Check-In & Board Train"}
          </button>
        </form>
      </TicketCard>
    </StationScene>
  );
}
