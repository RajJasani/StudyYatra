"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { signInWithGoogle } from "@/app/actions/auth";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

export default function SignupPage(): JSX.Element {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSignup(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      const res = await apiFetch<{ message: string; email: string }>("/auth/signup", {
        method: "POST",
        body: JSON.stringify({ name, email, password }),
      });
      setSuccessMsg(`${res.message} (${res.email})`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to register.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <StationScene stationBanner="MSOT JUNCTION • TICKET COUNTER">
      <TicketCard
        stationCode="TERM-SIGNUP"
        routeLabel="New Passenger Registration"
        tone="teal"
        className="shadow-ticket-lg"
        stub={
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm font-bold">
            <span className="text-sy-ink/75">MSOT email domain or allowlist required</span>
            <Link href="/login" className="text-sy-ink underline decoration-2 underline-offset-4">
              Already have a ticket? Sign In
            </Link>
          </div>
        }
      >
        <h1 className="font-display text-2xl font-extrabold text-sy-ink md:text-3xl">
          Book Your StudyYatra Rail Pass
        </h1>
        <p className="mt-1 text-sm font-semibold text-sy-ink/75">
          Register with your MSOT email address to track routes, streaks, and leagues.
        </p>

        {successMsg ? (
          <div
            role="status"
            className="mt-4 rounded-xl border-2 border-sy-ink bg-sy-teal/15 px-4 py-3 text-sm font-bold text-sy-ink"
          >
            {successMsg}
          </div>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-xl border-2 border-sy-ink bg-sy-hibiscus/15 px-4 py-3 text-sm font-bold text-sy-ink"
          >
            {errorMsg}
          </div>
        ) : null}

        <form action={signInWithGoogle} className="mt-5">
          <button
            type="submit"
            className="sy-ticket-btn flex w-full items-center justify-center gap-2 bg-white px-4 py-2.5 font-display text-base font-extrabold text-sy-ink"
          >
            <span>Sign Up with Google</span>
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-[2px] flex-1 bg-sy-ink/15" />
          <span className="font-display text-xs font-extrabold uppercase tracking-wider text-sy-ink/60">
            Or Register with Email
          </span>
          <div className="h-[2px] flex-1 bg-sy-ink/15" />
        </div>

        <form onSubmit={(e) => void handleSignup(e)} className="space-y-4">
          <div>
            <label htmlFor="signup-name" className="block text-sm font-extrabold text-sy-ink">
              Full Name
            </label>
            <input
              id="signup-name"
              name="name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aarav Sharma"
              className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3.5 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-sy-teal"
            />
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-sm font-extrabold text-sy-ink">
              MSOT Email
            </label>
            <input
              id="signup-email"
              name="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="aarav@msot.studyyatra.in"
              className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3.5 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-sy-teal"
            />
          </div>

          <div>
            <label htmlFor="signup-password" className="block text-sm font-extrabold text-sy-ink">
              Password (min 8 characters)
            </label>
            <input
              id="signup-password"
              name="password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
              className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3.5 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-sy-teal"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="sy-ticket-btn w-full bg-sy-saffron px-5 py-3 font-display text-base font-extrabold text-sy-ink disabled:opacity-60"
          >
            {submitting ? "Issuing Boarding Pass..." : "Create Account"}
          </button>
        </form>
      </TicketCard>
    </StationScene>
  );
}
