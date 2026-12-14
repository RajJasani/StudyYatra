import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LeaderboardView } from "./LeaderboardView";

const mockEmit = vi.fn();
const mockDisconnect = vi.fn();

vi.mock("socket.io-client", () => ({
  io: vi.fn(() => ({
    on: vi.fn(),
    emit: mockEmit,
    disconnect: mockDisconnect,
  })),
}));

vi.mock("@/lib/apiClient", () => ({
  apiFetch: vi.fn(async () => ({
    scope: "league",
    window: "weekly",
    periodKey: "2026-12-14",
    resetLabel: "Weekly • Local Passenger Zone • Resets Monday 00:00 IST",
    leagueInfo: {
      id: "lg-1",
      tier: 1,
      zoneName: "Local Passenger Zone",
      bracketNumber: 1,
      memberCount: 20,
    },
    entries: [
      {
        rank: 1,
        subjectKey: "u-1",
        displayName: "Deccan Flyer #12",
        avatarVariant: "generic-ticket",
        isAnonymous: true,
        isCurrentUser: false,
        score: 340,
        progressDeltaKm: 340,
        zoneTier: 1,
        zoneName: "Local Passenger Zone",
        campusCode: "MSOT-BLR",
        trackLabel: "PROMOTION_ZONE",
        movement: null,
      },
      {
        rank: 19,
        subjectKey: "u-2",
        displayName: "Aarav Sharma",
        avatarVariant: "train-pass",
        isAnonymous: false,
        isCurrentUser: true,
        score: 90,
        progressDeltaKm: 90,
        zoneTier: 1,
        zoneName: "Local Passenger Zone",
        campusCode: "MSOT-BLR",
        trackLabel: "CLIMBING_TRACK",
        movement: null,
      },
    ],
    viewerSummary: {
      optOutLeaderboard: false,
      isAnonymous: false,
      rank: 19,
      score: 90,
      progressDeltaKm: 90,
      climbingNote: "Climbing Track — 90 km logged this week toward the Top 5!",
    },
    personalBest: null,
  })),
}));

describe("LeaderboardView", () => {
  it("renders anonymized aliases, Promotion Zone, positive Climbing Track framing, and export links", async () => {
    render(<LeaderboardView />);

    await waitFor(() => {
      expect(screen.getByText(/Deccan Flyer #12/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Promotion Zone \(Top 5\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Climbing Track \(\+90 km\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Export CSV/i)).toBeInTheDocument();
    expect(screen.getByText(/Export PDF/i)).toBeInTheDocument();
    expect(screen.getByText(/Station Polling Fallback/i)).toBeInTheDocument();
  });
});
