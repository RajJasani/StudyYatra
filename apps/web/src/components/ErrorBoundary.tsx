"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { SignalAlertDoodle } from "./DoodleIcons";
import { TicketCard } from "./TicketCard";

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "Unexpected rendering interruption",
    };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error("StudyYatra ErrorBoundary caught an error:", error, errorInfo);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, message: "" });
  };

  public override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-xl px-4">
          <TicketCard
            stationCode="SIG-500"
            routeLabel="Signal Delay"
            tone="hibiscus"
            stub={
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-bold text-sy-ink/75">Error Boundary Recovery</span>
                <button
                  type="button"
                  onClick={this.handleReset}
                  className="sy-ticket-btn bg-sy-mango px-4 py-2 font-display text-sm font-extrabold text-sy-ink"
                >
                  Retry Section
                </button>
              </div>
            }
          >
            <div className="flex items-start gap-4">
              <SignalAlertDoodle className="h-12 w-14 shrink-0" />
              <div>
                <h2 className="font-display text-xl font-extrabold text-sy-ink">
                  {this.props.fallbackTitle ?? "This coach hit a signal delay"}
                </h2>
                <p className="mt-1 text-sm font-semibold text-sy-ink/80">{this.state.message}</p>
              </div>
            </div>
          </TicketCard>
        </div>
      );
    }

    return this.props.children;
  }
}
