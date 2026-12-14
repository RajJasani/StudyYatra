"use client";

import { TICKET_CLASS_ORDER, type AuthUser } from "@studyyatra/shared";
import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiClient";
import { LocomotiveDoodle } from "./DoodleIcons";
import { TicketCard } from "./TicketCard";

export function StationLobbyShell(): JSX.Element {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkedSession, setCheckedSession] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void apiFetch<{ user: AuthUser }>("/me")
      .then((res) => {
        if (cancelled) return;
        if (!res.user.onboardingCompleted) {
          router.replace("/onboarding");
          return;
        }
        setUser(res.user);
      })
      .catch(() => {
        // Unauthenticated visitor
      })
      .finally(() => {
        if (!cancelled) {
          setCheckedSession(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleLogout(): Promise<void> {
    await apiFetch<{ loggedOut: boolean }>("/auth/logout", { method: "POST" });
    setUser(null);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-4 py-12">
      <motion.div
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.35, ease: "easeOut" }}
      >
        <TicketCard
          stationCode="MSOT-00"
          routeLabel="StudyYatra Central Terminus"
          tone="saffron"
          className="shadow-ticket-lg"
          stub={
            <div className="flex flex-wrap items-center justify-between gap-3">
              {user ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-sy-ink">
                    <span>
                      Boarded as <strong>{user.isAnonymous ? user.displayAlias : user.name}</strong>
                    </span>
                    <span className="rounded-full border-2 border-sy-ink bg-sy-sky px-2.5 py-0.5 font-display text-xs font-extrabold">
                      {user.role}
                    </span>
                    {user.isAnonymous ? (
                      <span className="rounded-full border-2 border-sy-ink bg-sy-mango px-2.5 py-0.5 font-display text-xs font-extrabold">
                        Anonymous Mode On
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/quiz"
                      className="sy-ticket-btn bg-sy-mango px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                    >
                      Daily Quiz
                    </Link>
                    <Link
                      href="/badges"
                      className="sy-ticket-btn bg-sy-saffron px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                    >
                      Streaks &amp; Badges
                    </Link>
                    <Link
                      href="/leaderboards"
                      className="sy-ticket-btn bg-sy-cream px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                    >
                      Railway Zones
                    </Link>
                    <Link
                      href="/battles"
                      className="sy-ticket-btn bg-sy-hibiscus px-3 py-1.5 font-display text-xs font-extrabold text-white"
                    >
                      Team Battles
                    </Link>
                    <Link
                      href="/quiz/review"
                      className="sy-ticket-btn bg-sy-sky px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                    >
                      Revise Later
                    </Link>
                    <Link
                      href="/notifications"
                      className="sy-ticket-btn bg-white px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                    >
                      Alerts
                    </Link>
                    {user.role === "FACULTY" || user.role === "ADMIN" ? (
                      <>
                        <Link
                          href="/faculty/dashboard"
                          className="sy-ticket-btn bg-sy-saffron px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                        >
                          Stationmaster Desk
                        </Link>
                        <Link
                          href="/faculty/questions"
                          className="sy-ticket-btn bg-sy-teal px-3 py-1.5 font-display text-xs font-extrabold text-white"
                        >
                          Question Bank
                        </Link>
                        <Link
                          href="/faculty/quests"
                          className="sy-ticket-btn bg-sy-hibiscus px-3 py-1.5 font-display text-xs font-extrabold text-white"
                        >
                          Quest Studio
                        </Link>
                        <Link
                          href="/faculty/battles"
                          className="sy-ticket-btn bg-sy-mango px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                        >
                          Battle Studio
                        </Link>
                        <Link
                          href="/admin/integrity"
                          className="sy-ticket-btn bg-sy-ink px-3 py-1.5 font-display text-xs font-extrabold text-sy-cream"
                        >
                          Integrity Audit
                        </Link>
                        {user.role === "ADMIN" ? (
                          <Link
                            href="/admin/dashboard"
                            className="sy-ticket-btn bg-sy-sky px-3 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                          >
                            Control Tower
                          </Link>
                        ) : null}
                      </>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      className="sy-ticket-btn bg-white px-4 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                    >
                      Sign Out
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="font-display text-sm font-bold text-sy-ink/80">
                    {checkedSession ? "Ready for Boarding" : "Checking Platform Pass..."}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/login"
                      className="sy-ticket-btn bg-sy-mango px-4 py-1.5 font-display text-xs font-extrabold text-sy-ink"
                    >
                      Sign In
                    </Link>
                    <Link
                      href="/signup"
                      className="sy-ticket-btn bg-sy-teal px-4 py-1.5 font-display text-xs font-extrabold text-white"
                    >
                      Get Boarding Pass
                    </Link>
                  </div>
                </>
              )}
            </div>
          }
        >
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="max-w-xl">
              <p className="inline-block rounded-full border-2 border-sy-ink bg-sy-mango px-3 py-0.5 font-display text-xs font-extrabold uppercase tracking-wide text-sy-ink">
                MSOT Learning Journey
              </p>
              <h1 className="mt-3 font-display text-3xl font-extrabold leading-tight text-sy-ink md:text-4xl">
                StudyYatra Station Lobby
              </h1>
              <p className="mt-2 text-base font-semibold text-sy-ink/80">
                Subjects are routes, topics are stations, and verified learning actions earn
                kilometres toward your next ticket class.
              </p>
            </div>
            <LocomotiveDoodle className="h-20 w-28 shrink-0" />
          </div>

          <div className="mt-6 border-t-2 border-sy-ink/15 pt-5">
            <p className="font-display text-xs font-extrabold uppercase tracking-wider text-sy-ink/70">
              Ticket Class Progression
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {TICKET_CLASS_ORDER.map((tier, index) => (
                <li
                  key={tier}
                  className="rounded-full border-2 border-sy-ink bg-sy-cream px-3 py-1 font-display text-xs font-extrabold text-sy-ink tabular-nums"
                >
                  {index + 1}. {tier}
                </li>
              ))}
            </ul>
          </div>
        </TicketCard>
      </motion.div>
    </main>
  );
}
