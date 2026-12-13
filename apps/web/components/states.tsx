"use client";

import { useCallback, useState } from "react";
import { friendly } from "@/lib/errors";

// Shared loading / error / empty states (audit WE-04): three ad-hoc patterns
// ("Loading channels…", "loading…", "Loading studio…") and raw server error
// strings (a SQLSTATE "23505", an FFmpeg command line) were rendered on a
// dozen pages. One component per state, one friendly() mapper, and the rule:
// loading ? <Skeleton/> : error ? <ErrorBox/> : !items.length ? <Empty/> : list.

export const Skeleton = ({ rows = 3 }: { rows?: number }) => (
  <div aria-busy="true" aria-live="polite" className="space-y-2">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-9 rounded bg-canvas-deep animate-pulse" />
    ))}
  </div>
);

// The mapper itself lives in lib/errors.ts so the API client can use it too
// (audit WE-04: raw server text must never reach a screen).
export { friendly } from "@/lib/errors";

export const ErrorBox = ({ error, onRetry }: { error: string | null; onRetry?: () => void }) => {
  const [dismissed, setDismissed] = useState(false);
  if (!error || dismissed) return null;
  return (
    <div role="alert" className="rounded-md border border-error/40 bg-error/10 p-3 flex items-start gap-3">
      <p className="t-body-md text-error flex-1">{friendly(error)}</p>
      {onRetry && (
        <button className="t-caption underline text-error shrink-0" onClick={onRetry}>try again</button>
      )}
      <button aria-label="dismiss" className="t-caption text-ink-subdued shrink-0" onClick={() => setDismissed(true)}>✕</button>
    </div>
  );
};

export const Empty = ({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) => (
  <div className="rounded-md border border-hairline p-6 text-center">
    <p className="t-body-md text-on-canvas-subdued">{title}</p>
    {hint && <p className="t-caption text-ink-subdued mt-1">{hint}</p>}
    {action && <div className="mt-3">{action}</div>}
  </div>
);

// copy-to-clipboard with a fallback for insecure origins (audit CS-U3):
// navigator.clipboard is undefined on plain-http LAN testing, and the old
// optional chaining turned the click into a silent no-op
export function useCopy() {
  const [state, setState] = useState<string | null>(null);
  const copy = useCallback(async (text: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      setState("copied");
    } catch {
      setState("copy failed — select the text manually");
    }
    setTimeout(() => setState(null), 2500);
  }, []);
  return { copy, copied: state };
}
