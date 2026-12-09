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
  const res = await fetch(path, { ...init, headers, credentials: "same-origin" });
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
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

// useApi hook: fetch on mount + manual refresh
import { useCallback, useEffect, useState } from "react";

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

export function useApi<T = any>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    if (!path) { setLoading(false); return; }
    setLoading(true);
    api<T>(path)
      .then(d => { if (alive) { setData(d); setError(null); } })
      .catch(e => { if (alive) setError(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [path, tick, ...deps]);

  const refresh = useCallback(() => setTick(t => t + 1), []);
  return { data, error, loading, refresh };
}
