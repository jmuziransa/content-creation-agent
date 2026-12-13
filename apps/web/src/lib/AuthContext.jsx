"use client";
// AuthContext (rewritten against this backend): Base44's react-query session
// probe becomes a plain fetch of /api/auth/me with a module cache, matching
// the old web's 30s-TTL contract. The context shape the pages rely on
// ({ user, isAuthenticated, isLoadingAuth, authError, refresh, logout,
// navigateToLogin }) is unchanged, so no page JSX changes.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { db } from "@/lib/base44-db";
import { safeReturnTo, currentUrl } from "@/lib/authReturnTo";

const AuthContext = createContext(null);

let cache = null;      // { me, at }
const CACHE_TTL = 30_000;

async function fetchMe(force) {
  if (!force && cache && Date.now() - cache.at < CACHE_TTL) return cache.me;
  try {
    const me = await fetch("/api/auth/me", { credentials: "same-origin" }).then(r => r.json());
    cache = { me, at: Date.now() };
    return me;
  } catch {
    return { user: null, error: "network" };
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setAuthenticated] = useState(false);
  const [isLoadingAuth, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  const refresh = useCallback(async (force) => {
    const me = await fetchMe(force);
    if (me && me.setupRequired) {
      // first boot: no users exist yet — the setup page handles it
      setAuthError({ type: "setup_required", setupRequired: true });
      setUser(null);
      setAuthenticated(false);
      setLoading(false);
      return me;
    }
    setUser((me && me.user) || null);
    setAuthenticated(Boolean(me && me.user));
    setAuthError(me && me.user ? null : { type: "signed_out" });
    setLoading(false);
    return me;
  }, []);

  const logout = useCallback(async () => {
    await db.auth.logout();
    cache = null;
    setUser(null);
    setAuthenticated(false);
  }, []);

  const navigateToLogin = useCallback(() => {
    window.location.href = `/login?returnTo=${encodeURIComponent(currentUrl())}`;
  }, []);

  useEffect(() => { refresh(true); }, [refresh]);

  const value = useMemo(
    () => ({ user, isAuthenticated, isLoadingAuth, authError, refresh, logout, navigateToLogin }),
    [user, isAuthenticated, isLoadingAuth, authError, refresh, logout, navigateToLogin],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

export { safeReturnTo };
