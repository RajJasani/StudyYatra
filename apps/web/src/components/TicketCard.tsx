import type { ReactNode } from "react";

export type TicketHeaderTone = "saffron" | "teal" | "mango" | "hibiscus" | "sky";

const HEADER_TONE_CLASS: Record<TicketHeaderTone, string> = {
  saffron: "bg-sy-saffron text-sy-ink",
  teal: "bg-sy-teal text-white",
  mango: "bg-sy-mango text-sy-ink",
  hibiscus: "bg-sy-hibiscus text-white",
  sky: "bg-sy-sky text-sy-ink",
};

export interface TicketCardProps {
  stationCode: string;
  routeLabel: string;
  tone?: TicketHeaderTone;
  children: ReactNode;
  stub?: ReactNode;
  className?: string;
}

export function TicketCard({
  stationCode,
  routeLabel,
  tone = "saffron",
  children,
  stub,
  className = "",
}: TicketCardProps): JSX.Element {
  return (
    <section
      className={`relative overflow-hidden rounded-2xl border-[2.5px] border-sy-ink bg-white shadow-ticket ${className}`}
    >
      <header
        className={`flex items-center justify-between gap-2 border-b-[2.5px] border-sy-ink px-4 py-3 ${HEADER_TONE_CLASS[tone]}`}
      >
        <span className="min-w-0 font-display text-xs font-extrabold uppercase tracking-wider sm:text-sm">
          {routeLabel}
        </span>
        <span className="shrink-0 whitespace-nowrap rounded-full border-2 border-sy-ink bg-sy-cream px-2.5 py-0.5 font-display text-[11px] font-extrabold text-sy-ink tabular-nums sm:text-xs">
          {stationCode}
        </span>
      </header>

      <div className="p-6">{children}</div>

      {stub !== undefined ? (
        <div className="relative border-t-2 border-dashed border-sy-ink/35 bg-[#FFFDF8] px-6 py-4">
          <span
            aria-hidden="true"
            className="absolute -left-3 -top-3 h-6 w-6 rounded-full border-r-[2.5px] border-sy-ink bg-sy-cream"
          />
          <span
            aria-hidden="true"
            className="absolute -right-3 -top-3 h-6 w-6 rounded-full border-l-[2.5px] border-sy-ink bg-sy-cream"
          />
          {stub}
        </div>
      ) : null}
    </section>
  );
}
