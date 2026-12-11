"use client";

// API client: same-origin fetch (Next rewrites /api → the Express API),
// session cookie auth + CSRF token on mutations, JSON everywhere.

let csrfToken: string | null = null;

export function setCsrf(token: string | null) {
  csrfToken = token;
}

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || "GET").toUpperCase();
  const headers: Record<string, string> = {
    accept: "application/json",
    ...((init.headers as Record<string, string>) || {})
  };
  if (init.body && !headers["content-type"]) headers["content-type"] = "application/json";
  if (method !== "GET" && method !== "HEAD" && csrfToken) {
    headers["x-csrf-token"] = csrfToken;
  }
  let res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  // CSRF self-healing (audit WE-03): a stale token (session rotated
  // server-side) used to 403 every mutation in the tab with no recovery.
  // Refresh the token once and retry; give up loudly after that.
  if (res.status === 403 && method !== "GET" && !(init as any).__csrfRetried) {
    const text = await res.clone().text().catch(() => "");
    if (/csrf/i.test(text)) {
      const me = await fetch("/api/auth/me", { credentials: "same-origin" })
        .then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (me?.csrfToken) {
        csrfToken = me.csrfToken;
        headers["x-csrf-token"] = me.csrfToken;
        res = await fetch(path, { ...init, headers, credentials: "same-origin" });
      }
    }
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) {
    const err = new Error(data?.error || `request failed (${res.status})`);
    (err as any).status = res.status;
    (err as any).data = data;
    throw err;
  }
  // useApi instances don't share state — a mark-as-read on the notifications
  // page never reached the header bell (QA: badge stayed stale until a full
  // page refresh). After any notifications mutation, ping every mounted
  // listener so all copies refetch at once.
  if (method !== "GET" && method !== "HEAD" && path.startsWith("/api/notifications")) {
    emitNotificationsChanged();
  }
  return data as T;
}

export function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

export function fmtDuration(s: number | null | undefined): string {
  if (!s) return "—";
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m > 0 ? `${m}m ${sec}s` : `${sec}s`;
}

// Watch time in human units: "2d 5h", "4h 12m" — never "1.2Kh".
export function fmtWatchTime(seconds: number | null | undefined): string {
  const s = Math.round(Number(seconds) || 0);
  if (!s) return "—";
  const h = Math.floor(s / 3600);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h`;
  }
  if (h >= 1) return `${h}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 60)}m`;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds >= 0 && seconds < 60) return "just now";
  if (seconds < 0) {
    // future timestamps (scheduled publishes) rendered as "just now" —
    // show time remaining instead
    const ahead = -seconds;
    if (ahead < 3600) return `in ${Math.floor(ahead / 60)}m`;
    if (ahead < 86400) return `in ${Math.floor(ahead / 3600)}h`;
    return `in ${Math.floor(ahead / 86400)}d`;
  }
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

// useApi (audit WE-01): a real request lifecycle — AbortController on
// unmount/navigation, a 20s timeout, and a sequence number so an older
// response can never overwrite a newer one (the old `alive` boolean only
// guarded unmount, not ordering). The variable-length `deps` array is gone:
// it produced an invalid useEffect dependency array (React requires a
// constant length) and was the source of silent refetch loops.
import { useCallback, useEffect, useRef, useState } from "react";

// ── cross-instance notifications sync ────────────────────────────────
// api() emits through this after any /api/notifications mutation; the
// header bell, the inbox page and the overview each subscribe so their
// copy of the data (and the unread badge) updates the moment something
// is marked read anywhere in the app.
type NotificationsListener = () => void;
const notificationsListeners = new Set<NotificationsListener>();

export function onNotificationsChanged(fn: NotificationsListener): () => void {
  notificationsListeners.add(fn);
  return () => { notificationsListeners.delete(fn); };
}

function emitNotificationsChanged() {
  notificationsListeners.forEach(fn => fn());
}

export function useApi<T = any>(path: string | null, opts: { timeoutMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!path) { setLoading(false); return; }
    const id = ++seq.current;
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, opts.timeoutMs ?? 20_000);
    setLoading(true);
    api<T>(path, { signal: ctl.signal })
      .then(d => { if (id === seq.current) { setData(d); setError(null); } })
      .catch(e => {
        if (id !== seq.current) return; // a newer request owns the UI
        setError(timedOut ? "the request timed out" : e?.message || "request failed");
      })
      .finally(() => { if (id === seq.current) setLoading(false); });
    return () => { ctl.abort(); clearTimeout(timer); };
  }, [path, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(() => setTick(t => t + 1), []);
  return { data, error, loading, refresh };
}

// ── shared poller (audit WE-02) ───────────────────────────────────────
// One interval per data key, subscribed by every component that wants it,
// paused while the tab is hidden. Before this, nine components ran their
// own setInterval forever — an idle Clip Studio tab made ~21,600 requests
// a day per open tab.
type PollEntry = { timer: number; subs: Set<() => void> };
const polls = new Map<string, PollEntry>();

export function usePoll<T = any>(path: string | null, ms: number) {
  const { data, error, loading, refresh } = useApi<T>(path);
  useEffect(() => {
    if (!path) return;
    let entry = polls.get(path);
    if (!entry) {
      const e: PollEntry = { timer: 0, subs: new Set() };
      e.timer = window.setInterval(() => {
        if (document.hidden) return; // no requests for a tab nobody is looking at
        e.subs.forEach(fn => fn());
      }, ms);
      polls.set(path, e);
      entry = e;
    }
    entry.subs.add(refresh);
    return () => {
      const e = polls.get(path);
      if (!e) return;
      e.subs.delete(refresh);
      if (!e.subs.size) { clearInterval(e.timer); polls.delete(path); }
    };
  }, [path, ms, refresh]);
  return { data, error, loading, refresh };
}
