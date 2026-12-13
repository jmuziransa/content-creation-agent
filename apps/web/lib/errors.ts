// Turning a server error into something a person can act on.
//
// Audit WE-04: the API returned raw text — a SQLSTATE ("23505"), an FFmpeg
// command line, a Postgres constraint name — and twelve pages rendered
// `e.message` straight into a red box. This module is the single place where
// that text is translated, so no screen can invent its own version.
//
// It is deliberately dependency-free (no React): `lib/api.ts` uses it before
// an error ever reaches a component, and `components/states.tsx` re-exports it
// for components that want to render a message themselves.

export function friendly(msg: string): string {
  const m = String(msg || "").trim();
  if (!m) return "Something went wrong.";

  // Postgres unique-violation SQLSTATE
  if (m === "23505") return "That already exists.";
  // the same failure, described the way the driver describes it
  if (/duplicate key value violates unique constraint/i.test(m)) return "That already exists.";
  // a bare SQLSTATE in a longer message
  if (/\b23505\b/.test(m)) return "That already exists.";

  // a foreign-key violation: "insert or update on table ... violates foreign key constraint"
  if (/violates foreign key constraint/i.test(m)) return "That record is still referenced elsewhere.";

  // a command line leaked into the message
  if (/\b(ffmpeg|ffprobe)\b/i.test(m)) return "The media step failed. Check the server log for the details.";

  if (/timed out/i.test(m)) return "The server took too long — try again.";
  if (/aborted|timeout/i.test(m)) return "The server took too long — try again.";
  if (/fetch failed|network ?error|failed to fetch|ECONNREFUSED/i.test(m)) return "Can't reach the API. Is it running?";
  if (/authentication|not signed in|session expired|unauthorized/i.test(m)) return "Your session expired — reload to sign in again.";
  if (/forbidden|not allowed|permission/i.test(m)) return "You don't have permission to do that.";
  if (/validation|invalid|must be|required/i.test(m)) return m.length > 160 ? m.slice(0, 160) + "…" : m;

  return m.length > 160 ? m.slice(0, 160) + "…" : m;
}
