"use client";

// Last-resort boundary: fires when even the root layout throws. Everything
// else in the app is already covered by app/error.tsx — this exists so a
// layout-level crash still leaves a usable, on-brand escape hatch instead
// of a bare white page. global-error replaces the document, so it renders
// its own <html>/<body> with inline styles (no font/css assumptions).
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#110e08", color: "#f4f1ea", fontFamily: "ui-monospace, Menlo, Consolas, monospace", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ maxWidth: 560, padding: 32, border: "1px solid #2b2721", borderRadius: 14, background: "#16120c" }}>
          <div style={{ display: "inline-block", padding: "4px 10px", borderRadius: 999, background: "#3a2f14", color: "#ffb224", fontSize: 12, letterSpacing: "0.08em" }}>
            LAYOUT ERROR — CONTAINED
          </div>
          <h2 style={{ margin: "16px 0 8px", fontSize: 22, fontWeight: 700 }}>
            The console shell hit a bug
          </h2>
          <p style={{ margin: 0, color: "#8a8781", fontSize: 14, lineHeight: 1.6 }}>
            Something in the app frame failed to render. Individual pages and the API are not
            affected — retry the frame, or reload the studio.
          </p>
          {error?.message ? (
            <p style={{ margin: "14px 0 0", padding: 10, background: "#0d0a06", border: "1px solid #2b2721", borderRadius: 8, color: "#ff9f6e", fontSize: 12, wordBreak: "break-word" }}>
              {error.digest ? `[${error.digest}] ` : ""}{error.message}
            </p>
          ) : null}
          <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
            <button onClick={() => reset()} style={{ padding: "8px 16px", background: "#ccff00", color: "#110e08", fontWeight: 700, fontSize: 14, border: 0, borderRadius: 8, cursor: "pointer" }}>
              Retry
            </button>
            <a href="/overview" style={{ padding: "8px 16px", border: "1px solid #3a352e", color: "#f4f1ea", fontSize: 14, borderRadius: 8, textDecoration: "none" }}>
              Reload studio
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
