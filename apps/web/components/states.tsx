"use client";

import { useCallback, useState } from "react";

// Shared loading / error / empty states (audit WE-04): three ad-hoc patterns
// ("Loading channels…", "loading…", "Loading studio…") and raw server error
// strings (a SQLSTATE "23505", an FFmpeg command line) were rendered on a
// dozen pages. One component per state, one friendly() mapper, and the rule:
// loading ? <Skeleton/> : error ? <ErrorBox/> : !items.length ? <Empty/> : list.

export const Skeleton = ({ rows = 3 }: { rows?: number }) => (
  <div aria-busy="true" aria-live="polite" className="space-y-2">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-9 rounded bg-[#1c180d] animate-pulse" />
    ))}
  </div>
);

// never show a SQLSTATE or a command line — map statuses to something a
// person can act on
export function friendly(msg: string) {
  const m = String(msg || "");
  // the unique-violation SQLSTATE specifically — any 5-digit code used to
  // become "That already exists", sending users hunting for a rename that
  // was never the problem
  if (m === "23505") return "That already exists.";
  if (/timed out/i.test(m)) return "The server took too long — try again.";
  if (/fetch|network/i.test(m)) return "Can't reach the API. Is it running?";
  if (/authentication/i.test(m)) return "Your session expired — reload to sign in again.";
  return m.length > 160 ? m.slice(0, 160) + "…" : m;
}

export const ErrorBox = ({ error, onRetry }: { error: string | null; onRetry?: () => void }) => {
  const [dismissed, setDismissed] = useState(false);
  if (!error || dismissed) return null;
  return (
    <div role="alert" className="rounded-md border border-[#ff6b5e]/40 bg-[#ff6b5e]/10 p-3 flex items-start gap-3">
      <p className="t-body-md text-[#ff6b5e] flex-1">{friendly(error)}</p>
      {onRetry && (
        <button className="t-caption underline text-[#ff6b5e] shrink-0" onClick={onRetry}>try again</button>
      )}
      <button aria-label="dismiss" className="t-caption text-[#8a8781] shrink-0" onClick={() => setDismissed(true)}>✕</button>
    </div>
  );
};

export const Empty = ({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) => (
  <div className="rounded-md border border-[#35322d] p-6 text-center">
    <p className="t-body-md text-[#d9d9d9]">{title}</p>
    {hint && <p className="t-caption text-[#8a8781] mt-1">{hint}</p>}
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
