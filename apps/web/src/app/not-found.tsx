import Link from "next/link";
import { TrackSwitchDoodle } from "@/components/DoodleIcons";
import { TicketCard } from "@/components/TicketCard";

export default function NotFoundPage(): JSX.Element {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-4 py-12">
      <TicketCard
        stationCode="ERR-404"
        routeLabel="Wrong Platform"
        tone="sky"
        className="shadow-ticket-lg"
        stub={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-bold text-sy-ink/75">HTTP 404 • Uncharted Track</span>
            <Link
              href="/"
              className="sy-ticket-btn inline-block bg-sy-saffron px-4 py-2 font-display text-sm font-extrabold text-sy-ink"
            >
              Return to Central Terminus
            </Link>
          </div>
        }
      >
        <div className="flex items-start gap-4">
          <TrackSwitchDoodle className="h-14 w-16 shrink-0" />
          <div>
            <h1 className="font-display text-2xl font-extrabold text-sy-ink">
              Platform 404 — No Train on This Track
            </h1>
            <p className="mt-2 text-sm font-semibold text-sy-ink/80">
              The station or route you requested could not be found. Check the ticket address or
              head back to StudyYatra Central Terminus.
            </p>
          </div>
        </div>
      </TicketCard>
    </main>
  );
}
