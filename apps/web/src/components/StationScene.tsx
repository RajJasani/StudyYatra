"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { LocomotiveDoodle } from "./DoodleIcons";

export interface StationSceneProps {
  stationBanner?: string;
  children: ReactNode;
}

export function StationScene({
  stationBanner = "MSOT JUNCTION • PLATFORM 1",
  children,
}: StationSceneProps): JSX.Element {
  const prefersReducedMotion = useReducedMotion();

  return (
    <main className="relative min-h-screen overflow-x-hidden bg-sy-cream px-4 py-8 text-sy-ink md:py-12">
      <div className="mx-auto max-w-2xl">
        {/* Station Platform Canopy & Signboard */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 rounded-xl border-[2.5px] border-sy-ink bg-sy-mango px-4 py-1.5 shadow-btn">
            <span className="h-2.5 w-2.5 rounded-full border border-sy-ink bg-sy-teal" />
            <span className="font-display text-xs font-extrabold uppercase tracking-wider text-sy-ink md:text-sm">
              {stationBanner}
            </span>
          </div>
          <span className="rounded-full border-2 border-sy-ink bg-white px-3 py-1 font-display text-xs font-extrabold text-sy-ink">
            Train on Time
          </span>
        </div>

        {/* Animated Train Rolling Into Station */}
        <div
          aria-hidden="true"
          className="relative mb-6 overflow-hidden rounded-2xl border-[2.5px] border-sy-ink bg-[#FFFDF8] px-4 pt-4 shadow-ticket"
        >
          <div className="flex items-end justify-between">
            <motion.div
              initial={prefersReducedMotion ? false : { x: -160, opacity: 0.4 }}
              animate={{ x: 0, opacity: 1 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 70, damping: 16, mass: 0.9 }
              }
              className="flex items-end gap-2"
            >
              {/* Two passenger coaches + locomotive */}
              <div className="hidden h-9 w-20 rounded-lg border-[2.5px] border-sy-ink bg-sy-sky px-2 py-1.5 sm:flex sm:items-center sm:justify-around">
                <span className="h-3 w-4 rounded-sm border-2 border-sy-ink bg-sy-cream" />
                <span className="h-3 w-4 rounded-sm border-2 border-sy-ink bg-sy-cream" />
              </div>
              <div className="h-9 w-20 rounded-lg border-[2.5px] border-sy-ink bg-sy-teal px-2 py-1.5 flex items-center justify-around">
                <span className="h-3 w-4 rounded-sm border-2 border-sy-ink bg-sy-cream" />
                <span className="h-3 w-4 rounded-sm border-2 border-sy-ink bg-sy-cream" />
              </div>
              <LocomotiveDoodle className="h-12 w-16 shrink-0" />
            </motion.div>

            {/* Platform signal post */}
            <div className="flex flex-col items-center pb-0.5">
              <div className="flex flex-col gap-1 rounded-lg border-2 border-sy-ink bg-sy-ink p-1">
                <span className="h-2.5 w-2.5 rounded-full bg-sy-hibiscus/35" />
                <span className="h-2.5 w-2.5 rounded-full bg-sy-teal" />
              </div>
              <div className="h-5 w-1 bg-sy-ink" />
            </div>
          </div>

          {/* Track bed */}
          <div className="-mx-4 mt-1 flex items-center justify-between border-t-[2.5px] border-sy-ink bg-sy-saffron/25 px-3 py-1">
            {Array.from({ length: 12 }).map((_, idx) => (
              <span key={idx} className="h-1.5 w-4 rounded-sm bg-sy-ink/70" />
            ))}
          </div>
        </div>

        {/* Ticket Card Slot */}
        {children}
      </div>
    </main>
  );
}
