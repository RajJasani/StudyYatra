"use client";

import { TICKET_CLASS_ORDER } from "@studyyatra/shared";
import { motion } from "framer-motion";
import { LocomotiveDoodle } from "./DoodleIcons";
import { TicketCard } from "./TicketCard";

export function StationLobbyShell(): JSX.Element {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
      >
        <TicketCard
          stationCode="MSOT-00"
          routeLabel="StudyYatra Central Terminus"
          tone="saffron"
          className="shadow-ticket-lg"
          stub={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-display text-sm font-bold text-sy-ink/80">
                Platform Foundation Ready • Light Railway Theme Active
              </span>
              <span className="rounded-full border-2 border-sy-ink bg-sy-teal px-3 py-1 font-display text-xs font-extrabold text-white">
                Signal Green
              </span>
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
