"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { api, setCsrf, useApi } from "@/lib/api";
import { AppShell } from "@/components/app-shell";

// Auth guard for dashboard pages: redirects to /login when unauthenticated
// (or /setup on first boot), loads the CSRF token for mutations, and mounts
// the left side navigation shell.

// The last successful /api/auth/me is cached at module level: client-side
// navigation remounts this gate on every page, and re-fetching meant the
// full-screen "Loading studio…" flash appeared on each navigation (QA
// note). The cached session renders instantly; the fetch still runs and
// straightens things out if the session actually changed.
let meCache: any = null;

export function clearAuthCache() {
  meCache = null;
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { data: me, error } = useApi<any>("/api/auth/me");
  const view = me || meCache;

  useEffect(() => {
    if (me) meCache = me;
    if (!me) return;
    if (me.setupRequired) router.replace("/setup");
    else if (!me.user) router.replace("/login");
    else if (me.csrfToken) setCsrf(me.csrfToken);
  }, [me, router]);

  // 401 from /api/auth/me → login (in an effect, never during render)
  useEffect(() => {
    if (error && String(error).includes("authentication")) {
      meCache = null;
      router.replace("/login");
    }
  }, [error, router]);
  if (!view) {
    return (
      <main className="min-h-screen bg-[#110e08] grid place-items-center">
        <div className="flex items-center gap-3 text-[#8a8781]">
          <span className="w-2 h-2 rounded-full bg-[#ccff00] animate-pulse" />
          <span className="t-body-md">Loading studio…</span>
        </div>
      </main>
    );
  }
  if (view.setupRequired || !view.user) return null;

  return <Authed me={view}>{children}</Authed>;
}

function Authed({ me, children }: { me: any; children: React.ReactNode }) {
  // The shell keeps its own channels + notifications polling so the sidebar
  // stays in sync (new channels appear without a manual refresh).
  const { data } = useApi<any>("/api/channels");
  const channels = (data?.channels || []).map((c: any) => ({
    id: c.id, name: c.name, slug: c.slug, mode_id: c.mode_id, status: c.status
  }));
  return <AppShell channels={channels}>{children}</AppShell>;
}
