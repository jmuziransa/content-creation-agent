"use client";
// (studio) layout — the port of the export's _studio.jsx pathless layout:
// StudioProvider wraps StudioShell around every studio page. Auth gate:
// unauthenticated visitors land on /login with a returnTo, mirroring the
// old web's AuthGate contract (401 from /me → replace, no message matching).

import { useEffect } from "react";
import StudioShell from "@/components/studio/StudioShell";
import { StudioProvider } from "@/lib/studio/StudioProvider";
import { useAuth } from "@/lib/AuthContext";
import { currentUrl } from "@/lib/authReturnTo";

export default function StudioLayout({ children }) {
  const { isLoadingAuth, isAuthenticated } = useAuth();

  useEffect(() => {
    if (!isLoadingAuth && !isAuthenticated) {
      window.location.replace(`/login?returnTo=${encodeURIComponent(currentUrl())}`);
    }
  }, [isLoadingAuth, isAuthenticated]);

  if (isLoadingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[hsl(var(--primary))]" />
          Loading studio
        </div>
      </div>
    );
  }
  if (!isAuthenticated) return null;

  return (
    <StudioProvider>
      <StudioShell>{children}</StudioShell>
    </StudioProvider>
  );
}
