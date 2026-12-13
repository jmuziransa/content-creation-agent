"use client";

// Last-resort boundary: fires when even the root layout throws. Everything
// else in the app is already covered by app/error.tsx — this exists so a
// layout-level crash still leaves a usable, on-brand escape hatch instead
// of a bare white page. global-error replaces the document, so it renders
// its own <html>/<body> with inline styles (no font/css assumptions).
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "var(--canvas)", color: "var(--on-canvas-bright)", fontFamily: "ui-monospace, Menlo, Consolas, monospace", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ maxWidth: 560, padding: 32, border: "1px solid var(--hairline-mid)", borderRadius: 14, background: "var(--canvas-raised)" }}>
          <div style={{ display: "inline-block", padding: "4px 10px", borderRadius: 999, background: "var(--amber-bg)", color: "var(--amber)", fontSize: 12, letterSpacing: "0.08em" }}>
            LAYOUT ERROR — CONTAINED
          </div>
          <h2 style={{ margin: "16px 0 8px", fontSize: 22, fontWeight: 700 }}>
            The console shell hit a bug
          </h2>
          <p style={{ margin: 0, color: "var(--ink-subdued)", fontSize: 14, lineHeight: 1.6 }}>
            Something in the app frame failed to render. Individual pages and the API are not
            affected — retry the frame, or reload the studio.
          </p>
          {error?.message ? (
            <p style={{ margin: "14px 0 0", padding: 10, background: "var(--canvas-sunken)", border: "1px solid var(--hairline-mid)", borderRadius: 8, color: "var(--error-soft)", fontSize: 12, wordBreak: "break-word" }}>
              {error.digest ? `[${error.digest}] ` : ""}{error.message}
            </p>
          ) : null}
          <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
            <button onClick={() => reset()} style={{ padding: "8px 16px", background: "var(--primary)", color: "var(--canvas)", fontWeight: 700, fontSize: 14, border: 0, borderRadius: 8, cursor: "pointer" }}>
              Retry
            </button>
            <a href="/overview" style={{ padding: "8px 16px", border: "1px solid var(--hairline-light)", color: "var(--on-canvas-bright)", fontSize: 14, borderRadius: 8, textDecoration: "none" }}>
              Reload studio
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
