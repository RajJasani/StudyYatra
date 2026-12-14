import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ErrorPage from "@/app/error";
import NotFoundPage from "@/app/not-found";
import { ErrorBoundary } from "./ErrorBoundary";

describe("Web error boundaries and recovery pages", () => {
  it("renders themed fallback when a child throws and recovers on retry", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let shouldThrow = true;

    function FlakyCoach(): JSX.Element {
      if (shouldThrow) {
        throw new Error("Coach decoupled unexpectedly");
      }
      return <p>All coaches connected</p>;
    }

    render(
      <ErrorBoundary>
        <FlakyCoach />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/This coach hit a signal delay/i)).toBeInTheDocument();
    expect(screen.getByText(/Coach decoupled unexpectedly/i)).toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: /Retry Section/i }));
    expect(screen.getByText(/All coaches connected/i)).toBeInTheDocument();

    consoleSpy.mockRestore();
  });

  it("renders friendly StudyYatra 404 page", () => {
    render(<NotFoundPage />);
    expect(screen.getByText(/Platform 404/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Return to Central Terminus/i })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("renders friendly StudyYatra 500 error page with reset button", () => {
    const reset = vi.fn();
    render(<ErrorPage error={new Error("Track signal timeout")} reset={reset} />);
    expect(screen.getByRole("heading", { name: /Signal Delay/i })).toBeInTheDocument();
    expect(screen.getByText(/Track signal timeout/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Retry Journey/i }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
