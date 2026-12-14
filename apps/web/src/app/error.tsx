"use client";

import Link from "next/link";
import { SignalAlertDoodle } from "@/components/DoodleIcons";
import { TicketCard } from "@/components/TicketCard";

export interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps): JSX.Element {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-4 py-12">
      <TicketCard
        stationCode="ERR-500"
        routeLabel="Signal Delay"
        tone="hibiscus"
        className="shadow-ticket-lg"
        stub={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/"
              className="font-display text-sm font-extrabold text-sy-ink underline decoration-2 underline-offset-4"
            >
              Back to Central Terminus
            </Link>
            <button
              type="button"
              onClick={reset}
              className="sy-ticket-btn bg-sy-mango px-4 py-2 font-display text-sm font-extrabold text-sy-ink"
            >
              Retry Journey
            </button>
          </div>
        }
      >
        <div className="flex items-start gap-4">
          <SignalAlertDoodle className="h-14 w-16 shrink-0" />
          <div>
            <h1 className="font-display text-2xl font-extrabold text-sy-ink">
              Signal Delay — Something Went Off Track
            </h1>
            <p className="mt-2 text-sm font-semibold text-sy-ink/80">
              {error.message || "We hit an unexpected server signal issue. Please try again."}
            </p>
          </div>
        </div>
      </TicketCard>
    </main>
  );
}
