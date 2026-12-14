import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StationScene } from "./StationScene";

describe("StationScene", () => {
  it("renders station banner and children cleanly when prefers-reduced-motion is enabled", () => {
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
      <StationScene stationBanner="MSOT JUNCTION • TEST PLATFORM">
        <div>Boarding Pass Form</div>
      </StationScene>,
    );

    expect(screen.getByText(/MSOT JUNCTION • TEST PLATFORM/i)).toBeInTheDocument();
    expect(screen.getByText(/Boarding Pass Form/i)).toBeInTheDocument();
  });
});
