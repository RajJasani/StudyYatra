import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TrainRaceTrack } from "./TrainRaceTrack";

describe("TrainRaceTrack", () => {
  it("renders locomotives, normalized per-participant averages, and fairness explanation", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    render(
      <TrainRaceTrack
        normalizationExplanation="Fair Normalization: Ranked by Per-Participant Average XP."
        teams={[
          {
            id: "t1",
            teamKey: "SEC-SMALL",
            teamName: "MSOT-BLR • Small Express",
            sectionId: "s1",
            campusId: "c1",
            eligibleCount: 20,
            participantCount: 15,
            totalXp: 450,
            submissionCount: 25,
            perParticipantAvg: 30,
            rank: 1,
            isLeading: true,
          },
          {
            id: "t2",
            teamKey: "SEC-BIG",
            teamName: "MSOT-BLR • Big Express",
            sectionId: "s2",
            campusId: "c1",
            eligibleCount: 60,
            participantCount: 40,
            totalXp: 600,
            submissionCount: 45,
            perParticipantAvg: 15,
            rank: 2,
            isLeading: false,
          },
        ]}
      />,
    );

    expect(screen.getByText(/MSOT-BLR • Small Express/i)).toBeInTheDocument();
    expect(screen.getByText(/Avg: 30 km \/ participant/i)).toBeInTheDocument();
    expect(screen.getByText(/Leading Express/i)).toBeInTheDocument();
    expect(screen.getByText(/Total: 600 km/i)).toBeInTheDocument();
    expect(screen.getByText(/Fair Normalization/i)).toBeInTheDocument();
  });
});
