"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch } from "@/lib/apiClient";

function ForgotPasswordContent(): JSX.Element {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleRequestReset(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMsg(null);
    setMessage(null);
    setSubmitting(true);

    try {
      const res = await apiFetch<{ message: string }>("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setMessage(res.message);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to request reset.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmReset(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!token) return;
    setErrorMsg(null);
    setMessage(null);
    setSubmitting(true);

    try {
      const res = await apiFetch<{ message: string }>("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, newPassword }),
      });
      setMessage(res.message);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to reset password.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <StationScene stationBanner="MSOT JUNCTION • TICKET RECOVERY">
      <TicketCard
        stationCode="TERM-RESET"
        routeLabel="Ticket Recovery Desk"
        tone="sky"
        className="shadow-ticket-lg"
        stub={
          <div className="flex items-center justify-between text-sm font-bold">
            <span className="text-sy-ink/75">Single-use 1-hour recovery pass</span>
            <Link href="/login" className="text-sy-ink underline decoration-2 underline-offset-4">
              Return to Sign In
            </Link>
          </div>
        }
      >
        <h1 className="font-display text-2xl font-extrabold text-sy-ink">
          {token ? "Set a New Ticket Password" : "Recover Your Boarding Pass"}
        </h1>
        <p className="mt-1 text-sm font-semibold text-sy-ink/75">
          {token
            ? "Choose a new password (at least 8 characters). All prior sessions will be signed out."
            : "Enter your MSOT email and we will dispatch a password reset link."}
        </p>

        {message ? (
          <div
            role="status"
            className="mt-4 rounded-xl border-2 border-sy-ink bg-sy-teal/15 px-4 py-3 text-sm font-bold text-sy-ink"
          >
            {message}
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

        {token ? (
          <form onSubmit={(e) => void handleConfirmReset(e)} className="mt-5 space-y-4">
            <div>
              <label htmlFor="new-password" className="block text-sm font-extrabold text-sy-ink">
                New Password
              </label>
              <input
                id="new-password"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3.5 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-sy-teal"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="sy-ticket-btn w-full bg-sy-mango px-5 py-3 font-display text-base font-extrabold text-sy-ink disabled:opacity-60"
            >
              {submitting ? "Updating Password..." : "Reset Password"}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleRequestReset(e)} className="mt-5 space-y-4">
            <div>
              <label htmlFor="reset-email" className="block text-sm font-extrabold text-sy-ink">
                Registered Email
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@msot.studyyatra.in"
                className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3.5 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-sy-teal"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="sy-ticket-btn w-full bg-sy-mango px-5 py-3 font-display text-base font-extrabold text-sy-ink disabled:opacity-60"
            >
              {submitting ? "Sending Reset Link..." : "Send Reset Link"}
            </button>
          </form>
        )}
      </TicketCard>
    </StationScene>
  );
}

export default function ForgotPasswordPage(): JSX.Element {
  return (
    <Suspense
      fallback={
        <StationScene stationBanner="MSOT JUNCTION • TICKET RECOVERY">
          <TicketCard stationCode="TERM-RESET" routeLabel="Ticket Recovery Desk">
            <p className="font-display text-base font-bold text-sy-ink">Loading recovery desk...</p>
          </TicketCard>
        </StationScene>
      }
    >
      <ForgotPasswordContent />
    </Suspense>
  );
}
