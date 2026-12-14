"use client";

export interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps): JSX.Element {
  return (
    <html lang="en">
      <body
        style={{
          backgroundColor: "#FFF6E5",
          color: "#1D2B53",
          fontFamily: "system-ui, sans-serif",
          margin: 0,
          padding: "2rem",
        }}
      >
        <main
          style={{
            maxWidth: "32rem",
            margin: "4rem auto",
            backgroundColor: "#FFFFFF",
            border: "3px solid #1D2B53",
            borderRadius: "16px",
            boxShadow: "6px 6px 0px #1D2B53",
            padding: "1.5rem",
          }}
        >
          <h1 style={{ marginTop: 0 }}>StudyYatra Signal Delay (500)</h1>
          <p>{error.message || "An unexpected application error occurred."}</p>
          <button
            type="button"
            onClick={reset}
            style={{
              backgroundColor: "#FF9F1C",
              color: "#1D2B53",
              border: "2.5px solid #1D2B53",
              borderRadius: "12px",
              boxShadow: "3px 3px 0px #1D2B53",
              padding: "0.6rem 1.2rem",
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            Reload Terminus
          </button>
        </main>
      </body>
    </html>
  );
}
