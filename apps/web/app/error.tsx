"use client";

// Route-segment error boundary (plan §12.5): a render error in any page
// is contained here — the root layout, the channel shell and every other
// page keep working. The user gets a retry and a way out instead of a
// dead console.
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-col gap-5 items-start max-w-2xl">
      <div className="card p-6 w-full">
        <div className="chip chip-warn">Page error — contained</div>
        <h2 className="t-heading-md mt-4">This page hit a bug</h2>
        <p className="t-caption mt-3">
          The rest of the studio is unaffected — this is the only page that failed. Retry, or
          keep working from the navigation.
        </p>
        {error?.message ? (
          <p className="mono text-[13px] mt-4 p-3 tile text-error-soft break-words">
            {error.digest ? `[${error.digest}] ` : ""}{error.message}
          </p>
        ) : null}
        <div className="flex gap-3 mt-5">
          <button className="btn-primary" onClick={() => reset()}>Retry this page</button>
          <a className="btn-ghost" href="/overview">Back to overview</a>
        </div>
      </div>
    </div>
  );
}
