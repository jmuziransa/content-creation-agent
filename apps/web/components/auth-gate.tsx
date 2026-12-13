"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { setCsrf, useApi } from "@/lib/api";
import { AppShell } from "@/components/app-shell";

// Auth guard for dashboard pages: redirects to /login when unauthenticated
// (or /setup on first boot), loads the CSRF token for mutations, and mounts
// the left side navigation shell.

// The last successful /api/auth/me is cached at module level: client-side
// navigation remounts this gate on every page, and re-fetching meant the
// full-screen "Loading studio…" flash appeared on each navigation (QA
// note). The cached session renders instantly; the fetch still runs and
// straightens things out if the session actually changed.
// Audit WE-03: the cache now has a 30-second TTL — without one, a revoked
// session or a role changed by an admin kept rendering the old principal
// (and its old nav links) in every open tab until a full reload.
let meCache: { at: number; data: any } | null = null;
const ME_TTL_MS = 30_000;

export function clearAuthCache() {
  meCache = null;
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { data: me, errorStatus } = useApi<any>("/api/auth/me");
  const fresh = meCache && Date.now() - meCache.at < ME_TTL_MS ? meCache.data : null;
  const view = me || fresh;

  useEffect(() => {
    if (me) meCache = { at: Date.now(), data: me };
    if (!me) return;
    if (me.setupRequired) router.replace("/setup");
    else if (!me.user) router.replace("/login");
    else if (me.csrfToken) setCsrf(me.csrfToken);
  }, [me, router]);

  // 401 from /api/auth/me → login (in an effect, never during render).
  // The branch is on the HTTP status, not on the message text: the messages
  // are translated for humans now (audit WE-04), so matching on the word
  // "authentication" would silently stop working.
  useEffect(() => {
    if (errorStatus === 401) {
      meCache = null;
      router.replace("/login");
    }
  }, [errorStatus, router]);
  if (!view) {
    return (
      <main className="min-h-screen bg-canvas grid place-items-center">
        <div className="flex items-center gap-3 text-ink-subdued">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          <span className="t-body-md">Loading studio…</span>
        </div>
      </main>
    );
  }
  if (view.setupRequired || !view.user) return null;

  return <Authed>{children}</Authed>;
}

function Authed({ children }: { children: React.ReactNode }) {
  // The shell keeps its own channels + notifications polling so the sidebar
  // stays in sync (new channels appear without a manual refresh).
  const { data } = useApi<any>("/api/channels");
  const channels = (data?.channels || []).map((c: any) => ({
    id: c.id, name: c.name, slug: c.slug, mode_id: c.mode_id, status: c.status
  }));
  return <AppShell channels={channels}>{children}</AppShell>;
}
