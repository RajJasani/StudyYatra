"use client";

import type { BadgeCategoryType, BadgeIconKey } from "@studyyatra/shared";
import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";

export interface StudentBadgeView {
  id: string;
  code: string;
  name: string;
  description: string;
  category: BadgeCategoryType | string;
  iconKey: BadgeIconKey | string;
  unlocked: boolean;
  awardedAt: string | null;
}

interface StickerPalette {
  bg: string;
  accent: string;
  rim: string;
  glyph: string;
  tilt: number;
}

const STICKER_PALETTES: Record<BadgeIconKey, StickerPalette> = {
  first_km: { bg: "#FFF6E5", accent: "#FF9F1C", rim: "#FFD23F", glyph: "ticket", tilt: -2 },
  first_quiz: { bg: "#E0F7FA", accent: "#0FA3B1", rim: "#6EC6FF", glyph: "signal", tilt: 2 },
  quiz_5: { bg: "#FFF6E5", accent: "#6EC6FF", rim: "#0FA3B1", glyph: "whistle", tilt: -3 },
  quiz_10: { bg: "#FFF0F3", accent: "#EF476F", rim: "#FFD23F", glyph: "punch", tilt: 1.5 },
  quiz_25: { bg: "#FFF8DC", accent: "#FFD23F", rim: "#FF9F1C", glyph: "crown", tilt: -1.5 },
  streak_3: { bg: "#FFF6E5", accent: "#FF9F1C", rim: "#EF476F", glyph: "spark", tilt: 2.5 },
  streak_7: { bg: "#FFF8DC", accent: "#EF476F", rim: "#FFD23F", glyph: "clock", tilt: -2 },
  streak_14: { bg: "#E0F7FA", accent: "#0FA3B1", rim: "#FF9F1C", glyph: "wheel", tilt: 3 },
  streak_30: { bg: "#FFF8DC", accent: "#FFD23F", rim: "#EF476F", glyph: "loco", tilt: -2.5 },
  chai_break_saver: { bg: "#FFF6E5", accent: "#FF9F1C", rim: "#0FA3B1", glyph: "chai", tilt: 2 },
  coding_first: { bg: "#E8F6FF", accent: "#6EC6FF", rim: "#1D2B53", glyph: "terminal", tilt: -1.5 },
  coding_10: { bg: "#E0F7FA", accent: "#0FA3B1", rim: "#FFD23F", glyph: "gauge", tilt: 2 },
  coding_50: { bg: "#FFF6E5", accent: "#1D2B53", rim: "#FF9F1C", glyph: "switchyard", tilt: -2.5 },
  peer_helper_1: { bg: "#FFF0F3", accent: "#EF476F", rim: "#6EC6FF", glyph: "seat", tilt: 1.5 },
  peer_helper_10: { bg: "#E0F7FA", accent: "#0FA3B1", rim: "#FFD23F", glyph: "lantern", tilt: -2 },
  homework_express: {
    bg: "#FFF6E5",
    accent: "#FF9F1C",
    rim: "#0FA3B1",
    glyph: "parcel",
    tilt: 2.5,
  },
  attendance_regular: {
    bg: "#E8F6FF",
    accent: "#6EC6FF",
    rim: "#FF9F1C",
    glyph: "bogie",
    tilt: -1,
  },
  club_passenger: { bg: "#FFF0F3", accent: "#EF476F", rim: "#FFD23F", glyph: "compass", tilt: 2 },
  comeback_15: { bg: "#FFF8DC", accent: "#0FA3B1", rim: "#FF9F1C", glyph: "climb", tilt: -2 },
  comeback_25: { bg: "#FFF0F3", accent: "#EF476F", rim: "#FF9F1C", glyph: "rocket", tilt: 3 },
  recursion_quest: { bg: "#E0F7FA", accent: "#0FA3B1", rim: "#EF476F", glyph: "loop", tilt: -2 },
  python_terminus: {
    bg: "#FFF6E5",
    accent: "#FF9F1C",
    rim: "#0FA3B1",
    glyph: "terminus_py",
    tilt: 2,
  },
  dsa_terminus: { bg: "#E8F6FF", accent: "#0FA3B1", rim: "#6EC6FF", glyph: "tree", tilt: -1.5 },
  rajdhani_vip: { bg: "#FFF8DC", accent: "#FFD23F", rim: "#1D2B53", glyph: "crest", tilt: 1.5 },
};

function renderStickerGlyph(glyph: string, accent: string, rim: string): JSX.Element {
  const ink = "#1D2B53";
  switch (glyph) {
    case "ticket":
      return (
        <g>
          <rect
            x="20"
            y="31"
            width="48"
            height="26"
            rx="5"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
          />
          <circle cx="20" cy="44" r="4" fill="#FFF6E5" stroke={ink} strokeWidth="2" />
          <circle cx="68" cy="44" r="4" fill="#FFF6E5" stroke={ink} strokeWidth="2" />
          <line
            x1="33"
            y1="31"
            x2="33"
            y2="57"
            stroke={ink}
            strokeWidth="2"
            strokeDasharray="3 3"
          />
          <path d="M41 44h18M41 49h12" stroke={ink} strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="57" cy="39" r="3" fill={rim} stroke={ink} strokeWidth="1.5" />
        </g>
      );
    case "signal":
      return (
        <g>
          <rect x="37" y="18" width="14" height="36" rx="7" fill={ink} />
          <circle cx="44" cy="27" r="4.5" fill="#EF476F" />
          <circle cx="44" cy="38" r="4.5" fill="#FFD23F" />
          <circle cx="44" cy="49" r="4.5" fill={accent} />
          <rect x="42" y="54" width="4" height="16" fill={ink} />
          <path d="M32 70h24" stroke={ink} strokeWidth="3" strokeLinecap="round" />
        </g>
      );
    case "whistle":
      return (
        <g>
          <path
            d="M22 44a13 13 0 1 1 25 4l18-5v10l-18 3a13 13 0 0 1-25-12Z"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="34" cy="45" r="4" fill={rim} stroke={ink} strokeWidth="2" />
          <path d="M58 28l5-6M65 34l7-2" stroke={ink} strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );
    case "punch":
      return (
        <g>
          <rect
            x="24"
            y="24"
            width="40"
            height="40"
            rx="10"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
          />
          <path
            d="M33 44l7 7 15-16"
            fill="none"
            stroke="#FFF6E5"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="62" cy="26" r="6" fill={rim} stroke={ink} strokeWidth="2" />
        </g>
      );
    case "crown":
      return (
        <g>
          <path
            d="M20 58L25 32l12 11 7-17 7 17 12-11 5 26H20Z"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <rect
            x="20"
            y="58"
            width="48"
            height="8"
            rx="3"
            fill={rim}
            stroke={ink}
            strokeWidth="2.5"
          />
        </g>
      );
    case "spark":
      return (
        <g>
          <path
            d="M44 18l6 17 18 3-13 12 3 18-14-9-14 9 3-18-13-12 18-3 6-17Z"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="44" cy="45" r="6" fill={rim} stroke={ink} strokeWidth="2" />
        </g>
      );
    case "clock":
      return (
        <g>
          <circle cx="44" cy="46" r="20" fill="#FFF6E5" stroke={ink} strokeWidth="2.5" />
          <circle cx="44" cy="46" r="15" fill={rim} stroke={ink} strokeWidth="1.5" />
          <path d="M44 35v11l8 5" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" />
          <path d="M38 22h12" stroke={accent} strokeWidth="4" strokeLinecap="round" />
        </g>
      );
    case "wheel":
      return (
        <g>
          <circle cx="44" cy="44" r="21" fill={accent} stroke={ink} strokeWidth="2.5" />
          <circle cx="44" cy="44" r="13" fill="#FFF6E5" stroke={ink} strokeWidth="2" />
          <circle cx="44" cy="44" r="5" fill={rim} stroke={ink} strokeWidth="2" />
          <path d="M44 23v42M23 44h42M29 29l30 30M59 29L29 59" stroke={ink} strokeWidth="2" />
        </g>
      );
    case "loco":
      return (
        <g>
          <rect
            x="20"
            y="34"
            width="38"
            height="22"
            rx="4"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
          />
          <rect
            x="44"
            y="23"
            width="20"
            height="33"
            rx="3"
            fill={rim}
            stroke={ink}
            strokeWidth="2.5"
          />
          <rect x="25" y="24" width="7" height="10" rx="2" fill={ink} />
          <circle cx="30" cy="60" r="6" fill="#FFF6E5" stroke={ink} strokeWidth="2.5" />
          <circle cx="46" cy="60" r="6" fill="#FFF6E5" stroke={ink} strokeWidth="2.5" />
          <circle cx="60" cy="60" r="5" fill="#FFF6E5" stroke={ink} strokeWidth="2.5" />
        </g>
      );
    case "chai":
      return (
        <g>
          <path
            d="M28 34h30l-4 28c-.5 3-3 5-6 5H38c-3 0-5.5-2-6-5l-4-28Z"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <ellipse cx="43" cy="34" rx="15" ry="4" fill="#FFF6E5" stroke={ink} strokeWidth="2" />
          <path
            d="M36 25c0-4 4-4 4-8M46 25c0-4 4-4 4-8"
            fill="none"
            stroke={rim}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>
      );
    case "terminal":
      return (
        <g>
          <rect
            x="19"
            y="26"
            width="50"
            height="36"
            rx="6"
            fill={ink}
            stroke={ink}
            strokeWidth="2.5"
          />
          <path
            d="M29 38l8 6-8 6M42 50h14"
            fill="none"
            stroke={accent}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    case "gauge":
      return (
        <g>
          <path
            d="M22 56a22 22 0 1 1 44 0Z"
            fill={rim}
            stroke={ink}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M44 56l12-16" stroke={accent} strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="44" cy="56" r="5" fill={ink} />
        </g>
      );
    case "switchyard":
      return (
        <g>
          <path
            d="M22 64V24M66 64V44c0-10-18-10-22-20"
            fill="none"
            stroke={accent}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <circle cx="22" cy="24" r="5" fill={rim} stroke={ink} strokeWidth="2" />
          <circle cx="66" cy="64" r="5" fill={rim} stroke={ink} strokeWidth="2" />
          <circle cx="22" cy="64" r="5" fill={rim} stroke={ink} strokeWidth="2" />
        </g>
      );
    case "seat":
      return (
        <g>
          <rect
            x="21"
            y="25"
            width="46"
            height="30"
            rx="6"
            fill={rim}
            stroke={ink}
            strokeWidth="2.5"
          />
          <circle cx="36" cy="40" r="6" fill={accent} stroke={ink} strokeWidth="2" />
          <circle cx="52" cy="40" r="6" fill="#FFF6E5" stroke={ink} strokeWidth="2" />
          <rect
            x="21"
            y="55"
            width="46"
            height="8"
            rx="3"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
          />
        </g>
      );
    case "lantern":
      return (
        <g>
          <path
            d="M35 28h18l4 24H31l4-24Z"
            fill={rim}
            stroke={ink}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="44" cy="40" r="6" fill={accent} stroke={ink} strokeWidth="2" />
          <rect x="33" y="52" width="22" height="8" rx="2" fill={ink} />
          <path d="M36 28a8 8 0 0 1 16 0" fill="none" stroke={ink} strokeWidth="2.5" />
        </g>
      );
    case "parcel":
      return (
        <g>
          <rect
            x="23"
            y="27"
            width="42"
            height="34"
            rx="5"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
          />
          <rect x="38" y="27" width="12" height="34" fill={rim} stroke={ink} strokeWidth="2" />
          <path d="M23 41h42" stroke={ink} strokeWidth="2.5" />
        </g>
      );
    case "bogie":
      return (
        <g>
          <rect
            x="19"
            y="28"
            width="50"
            height="26"
            rx="5"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
          />
          <rect
            x="25"
            y="34"
            width="10"
            height="10"
            rx="2"
            fill="#FFF6E5"
            stroke={ink}
            strokeWidth="2"
          />
          <rect
            x="39"
            y="34"
            width="10"
            height="10"
            rx="2"
            fill="#FFF6E5"
            stroke={ink}
            strokeWidth="2"
          />
          <rect
            x="53"
            y="34"
            width="10"
            height="10"
            rx="2"
            fill="#FFF6E5"
            stroke={ink}
            strokeWidth="2"
          />
          <circle cx="30" cy="59" r="5" fill={rim} stroke={ink} strokeWidth="2" />
          <circle cx="58" cy="59" r="5" fill={rim} stroke={ink} strokeWidth="2" />
        </g>
      );
    case "compass":
      return (
        <g>
          <circle cx="44" cy="44" r="21" fill="#FFF6E5" stroke={ink} strokeWidth="2.5" />
          <path
            d="M44 27l7 17-7 17-7-17 7-17Z"
            fill={accent}
            stroke={ink}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="44" cy="44" r="4" fill={rim} stroke={ink} strokeWidth="2" />
        </g>
      );
    case "climb":
      return (
        <g>
          <path
            d="M22 60l14-14 10 8 20-24"
            fill="none"
            stroke={accent}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M56 30h10v10"
            fill="none"
            stroke={ink}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="22" cy="60" r="4" fill={rim} stroke={ink} strokeWidth="2" />
        </g>
      );
    case "rocket":
      return (
        <g>
          <path
            d="M44 19c10 9 13 21 11 33H33c-2-12 1-24 11-33Z"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
          />
          <circle cx="44" cy="37" r="5" fill="#FFF6E5" stroke={ink} strokeWidth="2" />
          <path
            d="M33 46l-7 9h7M55 46l7 9h-7M39 52l5 12 5-12"
            fill={rim}
            stroke={ink}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </g>
      );
    case "loop":
      return (
        <g>
          <path
            d="M32 52c-7 0-12-4-12-10s5-10 12-10c10 0 14 20 24 20 7 0 12-4 12-10s-5-10-12-10c-10 0-14 20-24 20Z"
            fill="none"
            stroke={accent}
            strokeWidth="5"
            strokeLinecap="round"
          />
          <circle cx="44" cy="42" r="4.5" fill={rim} stroke={ink} strokeWidth="2" />
        </g>
      );
    case "terminus_py":
      return (
        <g>
          <rect
            x="22"
            y="25"
            width="44"
            height="36"
            rx="8"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
          />
          <path
            d="M32 37c0-4 24-4 24 2s-24 2-24 8 24 6 24 2"
            fill="none"
            stroke="#FFF6E5"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <circle cx="34" cy="34" r="2.5" fill={ink} />
        </g>
      );
    case "tree":
      return (
        <g>
          <path
            d="M44 26L28 44M44 26l16 18M28 44l-7 16M28 44l7 16M60 44l7 16"
            stroke={ink}
            strokeWidth="2.5"
          />
          <circle cx="44" cy="26" r="6" fill={accent} stroke={ink} strokeWidth="2" />
          <circle cx="28" cy="44" r="5" fill={rim} stroke={ink} strokeWidth="2" />
          <circle cx="60" cy="44" r="5" fill={rim} stroke={ink} strokeWidth="2" />
          <circle cx="21" cy="60" r="4.5" fill="#FFD23F" stroke={ink} strokeWidth="2" />
          <circle cx="35" cy="60" r="4.5" fill="#FFD23F" stroke={ink} strokeWidth="2" />
          <circle cx="67" cy="60" r="4.5" fill="#FFD23F" stroke={ink} strokeWidth="2" />
        </g>
      );
    case "crest":
    default:
      return (
        <g>
          <path
            d="M24 24h40v22c0 12-20 20-20 20S24 58 24 46V24Z"
            fill={accent}
            stroke={ink}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path
            d="M44 31l3.5 7 7.5 1-5.5 5.3 1.3 7.7L44 48.2 37.2 52l1.3-7.7L33 39l7.5-1L44 31Z"
            fill="#FFF6E5"
            stroke={ink}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </g>
      );
  }
}

export function BadgeStickerSvg({
  iconKey,
  unlocked,
  name,
  size = 88,
}: {
  iconKey: string;
  unlocked: boolean;
  name: string;
  size?: number;
}): JSX.Element {
  const palette = STICKER_PALETTES[iconKey as BadgeIconKey] ?? STICKER_PALETTES.first_km;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 88 88"
      role="img"
      aria-label={`${name} badge sticker (${unlocked ? "unlocked" : "locked"})`}
      className={unlocked ? "drop-shadow-[2px_3px_0_#1D2B53]" : "opacity-45 grayscale"}
    >
      {/* Die-cut white outer sticker halo */}
      <circle
        cx="44"
        cy="44"
        r="41"
        fill="#FFFFFF"
        stroke="#1D2B53"
        strokeWidth="2.5"
        strokeDasharray={unlocked ? undefined : "5 4"}
      />
      <circle
        cx="44"
        cy="44"
        r="35"
        fill={unlocked ? palette.bg : "#F2ECE0"}
        stroke="#1D2B53"
        strokeWidth="2"
      />
      {renderStickerGlyph(palette.glyph, palette.accent, palette.rim)}
    </svg>
  );
}

export function BadgeStickerCard({
  badge,
  index,
  onSelect,
}: {
  badge: StudentBadgeView;
  index: number;
  onSelect?: (badge: StudentBadgeView) => void;
}): JSX.Element {
  const prefersReducedMotion = useReducedMotion();
  const palette = STICKER_PALETTES[badge.iconKey as BadgeIconKey] ?? STICKER_PALETTES.first_km;
  const tilt = palette.tilt;

  return (
    <motion.button
      type="button"
      onClick={() => onSelect?.(badge)}
      initial={
        prefersReducedMotion
          ? false
          : badge.unlocked
            ? { scale: 0.72, rotate: tilt - 10, opacity: 0 }
            : { opacity: 0, y: 8 }
      }
      animate={{ scale: 1, rotate: badge.unlocked ? tilt : 0, opacity: 1, y: 0 }}
      {...(prefersReducedMotion ? {} : { whileHover: { scale: 1.04, rotate: 0 } })}
      transition={
        prefersReducedMotion
          ? { duration: 0 }
          : {
              type: "spring",
              stiffness: 280,
              damping: 20,
              delay: Math.min(index * 0.025, 0.4),
            }
      }
      className={`group flex flex-col items-center rounded-2xl border-3 border-sy-ink p-4 text-center transition ${
        badge.unlocked ? "bg-white shadow-ticket hover:bg-sy-cream" : "border-dashed bg-sy-cream/70"
      }`}
    >
      <BadgeStickerSvg iconKey={badge.iconKey} unlocked={badge.unlocked} name={badge.name} />
      <span className="mt-3 rounded-full border border-sy-ink bg-sy-sky/40 px-2 py-0.5 font-display text-[11px] font-extrabold uppercase tracking-wider text-sy-ink">
        {badge.category.replace("_", " ")}
      </span>
      <h3 className="mt-1.5 font-display text-sm font-extrabold text-sy-ink">{badge.name}</h3>
      <p className="mt-1 text-xs leading-snug text-sy-ink/75">{badge.description}</p>
      <span className="mt-2 font-display text-[11px] font-bold text-sy-teal">
        {badge.unlocked
          ? badge.awardedAt
            ? `Stamped ${new Date(badge.awardedAt).toLocaleDateString("en-IN")}`
            : "Stamped!"
          : "Locked"}
      </span>
    </motion.button>
  );
}

export function BadgeUnlockModal({
  badge,
  onClose,
}: {
  badge: StudentBadgeView | null;
  onClose: () => void;
}): JSX.Element | null {
  const prefersReducedMotion = useReducedMotion();
  const [stampReplayKey, setStampReplayKey] = useState(0);

  if (!badge) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-sy-ink/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${badge.name} sticker preview`}
    >
      <motion.div
        key={`${badge.id}-${stampReplayKey}`}
        initial={prefersReducedMotion ? false : { scale: 1.45, rotate: -14, opacity: 0 }}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={
          prefersReducedMotion ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 18 }
        }
        className="w-full max-w-sm rounded-3xl border-3 border-sy-ink bg-sy-cream p-6 text-center shadow-ticket-lg"
      >
        <div className="flex justify-center">
          <BadgeStickerSvg
            iconKey={badge.iconKey}
            unlocked={badge.unlocked}
            name={badge.name}
            size={128}
          />
        </div>
        <p className="mt-3 font-display text-xs font-extrabold uppercase tracking-widest text-sy-hibiscus">
          {badge.unlocked ? "Luggage Tag Stamped!" : "Station Stamp Preview"}
        </p>
        <h3 className="mt-1 font-display text-2xl font-extrabold text-sy-ink">{badge.name}</h3>
        <p className="mt-2 text-sm font-medium text-sy-ink/80">{badge.description}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {badge.unlocked ? (
            <button
              type="button"
              onClick={() => setStampReplayKey((k) => k + 1)}
              className="sy-ticket-btn bg-sy-mango px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
            >
              Replay Stamp
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="sy-ticket-btn bg-white px-4 py-2 font-display text-xs font-extrabold text-sy-ink"
          >
            Close
          </button>
        </div>
      </motion.div>
    </div>
  );
}
