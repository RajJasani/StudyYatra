"use client";

import type { AuthUser } from "@studyyatra/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { signInWithGoogle } from "@/app/actions/auth";
import { StationScene } from "@/components/StationScene";
import { TicketCard } from "@/components/TicketCard";
import { apiFetch, type ApiClientError } from "@/lib/apiClient";

const OAUTH_ERRORS: Record<string, string> = {
  domain_not_allowed: "Your Google email domain is not on the MSOT domain or admin allowlist.",
  oauth_failed: "Google sign-in could not be completed. Please try again.",
};

function LoginFormContent(): JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();
  const verifyToken = searchParams.get("verifyToken");
  const oauthErrorParam = searchParams.get("error");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(
    oauthErrorParam ? (OAUTH_ERRORS[oauthErrorParam] ?? "Sign-in failed.") : null,
  );
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!verifyToken) {
      return;
    }

    let cancelled = false;
    void apiFetch<{ verified: boolean; message: string }>("/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ token: verifyToken }),
    })
      .then((res) => {
        if (!cancelled) {
          setInfoMsg(res.message);
          setErrorMsg(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Verification failed.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [verifyToken]);

  async function handleLogin(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setNeedsVerification(false);
    setSubmitting(true);

    try {
      const data = await apiFetch<{ user: AuthUser }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      router.push(data.user.onboardingCompleted ? "/" : "/onboarding");
    } catch (err: unknown) {
      const apiErr = err as Partial<ApiClientError>;
      if (apiErr.code === "EMAIL_NOT_VERIFIED") {
        setNeedsVerification(true);
      }
      setErrorMsg(err instanceof Error ? err.message : "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendVerification(): Promise<void> {
    if (!email) return;
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ message: string }>("/auth/resend-verification", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setInfoMsg(res.message);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to resend verification.");
    }
  }

  return (
    <StationScene stationBanner="MSOT JUNCTION • BOARDING GATE">
      <TicketCard
        stationCode="TERM-LOGIN"
        routeLabel="StudyYatra Boarding Pass"
        tone="saffron"
        className="shadow-ticket-lg"
        stub={
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm font-bold">
            <Link href="/signup" className="text-sy-ink underline decoration-2 underline-offset-4">
              New passenger? Get a Ticket
            </Link>
            <Link
              href="/forgot-password"
              className="text-sy-teal underline decoration-2 underline-offset-4"
            >
              Forgot Password?
            </Link>
          </div>
        }
      >
        <h1 className="font-display text-2xl font-extrabold text-sy-ink md:text-3xl">
          Board Your StudyYatra Train
        </h1>
        <p className="mt-1 text-sm font-semibold text-sy-ink/75">
          Sign in with your MSOT Google account or registered email ticket.
        </p>

        {infoMsg ? (
          <div
            role="status"
            className="mt-4 rounded-xl border-2 border-sy-ink bg-sy-teal/15 px-4 py-3 text-sm font-bold text-sy-ink"
          >
            {infoMsg}
          </div>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-xl border-2 border-sy-ink bg-sy-hibiscus/15 px-4 py-3 text-sm font-bold text-sy-ink"
          >
            <p>{errorMsg}</p>
            {needsVerification ? (
              <button
                type="button"
                onClick={() => void handleResendVerification()}
                className="mt-2 text-xs font-extrabold underline decoration-2 underline-offset-2"
              >
                Resend verification link
              </button>
            ) : null}
          </div>
        ) : null}

        <form action={signInWithGoogle} className="mt-5">
          <button
            type="submit"
            className="sy-ticket-btn flex w-full items-center justify-center gap-2 bg-white px-4 py-2.5 font-display text-base font-extrabold text-sy-ink"
          >
            <span>Continue with Google</span>
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-[2px] flex-1 bg-sy-ink/15" />
          <span className="font-display text-xs font-extrabold uppercase tracking-wider text-sy-ink/60">
            Or Email Ticket
          </span>
          <div className="h-[2px] flex-1 bg-sy-ink/15" />
        </div>

        <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-sm font-extrabold text-sy-ink">
              MSOT Email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@msot.studyyatra.in"
              className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3.5 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-sy-teal"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-extrabold text-sy-ink">
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="mt-1 w-full rounded-xl border-[2.5px] border-sy-ink bg-sy-cream/40 px-3.5 py-2.5 text-sm font-bold text-sy-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-sy-teal"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="sy-ticket-btn w-full bg-sy-mango px-5 py-3 font-display text-base font-extrabold text-sy-ink disabled:opacity-60"
          >
            {submitting ? "Checking Ticket..." : "Sign In"}
          </button>
        </form>
      </TicketCard>
    </StationScene>
  );
}

export default function LoginPage(): JSX.Element {
  return (
    <Suspense
      fallback={
        <StationScene stationBanner="MSOT JUNCTION • BOARDING GATE">
          <TicketCard stationCode="TERM-LOGIN" routeLabel="StudyYatra Boarding Pass">
            <p className="font-display text-base font-bold text-sy-ink">Loading boarding gate...</p>
          </TicketCard>
        </StationScene>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
