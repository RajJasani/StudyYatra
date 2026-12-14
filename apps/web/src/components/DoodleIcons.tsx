import type { SVGProps } from "react";

export function LocomotiveDoodle(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg
      viewBox="0 0 64 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <rect
        x="8"
        y="16"
        width="36"
        height="18"
        rx="4"
        fill="#FF9F1C"
        stroke="#1D2B53"
        strokeWidth="2.5"
      />
      <rect
        x="34"
        y="10"
        width="16"
        height="24"
        rx="3"
        fill="#FFD23F"
        stroke="#1D2B53"
        strokeWidth="2.5"
      />
      <rect
        x="38"
        y="14"
        width="8"
        height="7"
        rx="1.5"
        fill="#6EC6FF"
        stroke="#1D2B53"
        strokeWidth="2"
      />
      <path
        d="M15 16V10H22V16"
        fill="#0FA3B1"
        stroke="#1D2B53"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M50 28L58 34H50V28Z" fill="#EF476F" stroke="#1D2B53" strokeWidth="2.5" />
      <circle cx="17" cy="36" r="5" fill="#FFF6E5" stroke="#1D2B53" strokeWidth="2.5" />
      <circle cx="30" cy="36" r="5" fill="#FFF6E5" stroke="#1D2B53" strokeWidth="2.5" />
      <circle cx="44" cy="36" r="5" fill="#FFF6E5" stroke="#1D2B53" strokeWidth="2.5" />
      <path d="M4 41H60" stroke="#1D2B53" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function TrackSwitchDoodle(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg
      viewBox="0 0 64 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M8 36H34L54 16"
        stroke="#1D2B53"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M34 36H56"
        stroke="#0FA3B1"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="5 5"
      />
      <circle cx="34" cy="36" r="5" fill="#FFD23F" stroke="#1D2B53" strokeWidth="2.5" />
      <rect
        x="14"
        y="10"
        width="18"
        height="14"
        rx="3"
        fill="#EF476F"
        stroke="#1D2B53"
        strokeWidth="2.5"
      />
      <path d="M23 14V20M23 24V36" stroke="#1D2B53" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function SignalAlertDoodle(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg
      viewBox="0 0 64 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <rect
        x="22"
        y="6"
        width="20"
        height="30"
        rx="8"
        fill="#FFD23F"
        stroke="#1D2B53"
        strokeWidth="2.5"
      />
      <circle cx="32" cy="15" r="4.5" fill="#EF476F" stroke="#1D2B53" strokeWidth="2" />
      <circle cx="32" cy="27" r="4.5" fill="#FFF6E5" stroke="#1D2B53" strokeWidth="2" />
      <path d="M32 36V44M22 44H42" stroke="#1D2B53" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
