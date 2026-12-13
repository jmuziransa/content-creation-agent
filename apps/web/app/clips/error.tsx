"use client";

// Clip Studio error boundary (audit CS-U4).
//
// One malformed row used to blank the whole page: the list, the import form
// and the cookies manager all live in one component tree, so a render error
// anywhere took the studio with it. This boundary keeps the failure local —
// the studio is replaced by a message and a retry, not by a white screen.

export default function ClipsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="min-h-screen bg-canvas grid place-items-center px-6">
      <div className="card p-8 max-w-lg w-full">
        <p className="t-caption uppercase tracking-wider text-error">Clip Studio</p>
        <h1 className="t-heading-md mt-2">This screen hit an error</h1>
        <p className="t-body-md text-on-canvas-subdued mt-2">
          Your imports are safe — they live in the database. Reload the studio and try again; if it keeps
          happening, the server log has the details.
        </p>
        {error?.digest && <p className="t-caption text-ink-subdued mt-3">reference: {error.digest}</p>}
        <div className="flex gap-3 mt-6">
          <button className="btn-primary" onClick={() => reset()}>Try again</button>
          <a className="btn-ghost" href="/overview">Back to overview</a>
        </div>
      </div>
    </main>
  );
}
