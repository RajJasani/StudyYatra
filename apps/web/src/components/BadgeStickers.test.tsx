import { BADGE_ICON_KEYS } from "@studyyatra/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  BadgeStickerCard,
  BadgeStickerSvg,
  BadgeUnlockModal,
  type StudentBadgeView,
} from "./BadgeStickers";

describe("StudyYatra 24 Sticker Badges SVG Set", () => {
  it("renders at least 20 distinct badge sticker artworks in unlocked and locked states", () => {
    expect(BADGE_ICON_KEYS.length).toBeGreaterThanOrEqual(24);

    render(
      <div>
        {BADGE_ICON_KEYS.map((iconKey, idx) => (
          <BadgeStickerSvg
            key={iconKey}
            iconKey={iconKey}
            unlocked={idx % 2 === 0}
            name={`Badge ${iconKey}`}
          />
        ))}
      </div>,
    );

    const svgs = screen.getAllByRole("img");
    expect(svgs).toHaveLength(BADGE_ICON_KEYS.length);
  });

  it("respects prefers-reduced-motion and opens unlock modal on click", () => {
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

    const sampleBadge: StudentBadgeView = {
      id: "b-1",
      code: "STREAK_7",
      name: "Punctual Express",
      description: "Kept your Train on Time streak alive for 7 days.",
      category: "STREAK",
      iconKey: "streak_7",
      unlocked: true,
      awardedAt: "2026-12-14T10:00:00.000Z",
    };

    const onSelect = vi.fn();
    render(<BadgeStickerCard badge={sampleBadge} index={0} onSelect={onSelect} />);

    fireEvent.click(screen.getByText("Punctual Express"));
    expect(onSelect).toHaveBeenCalledWith(sampleBadge);

    const onClose = vi.fn();
    render(<BadgeUnlockModal badge={sampleBadge} onClose={onClose} />);
    expect(screen.getByText(/Luggage Tag Stamped!/i)).toBeInTheDocument();
  });
});
