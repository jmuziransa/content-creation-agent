"use client";
// Base44 `db` compatibility layer. The exported auth components call
// db.auth.hasToken/me/logout/register/verifyOtp/... — every method maps onto
// this backend's real /api/auth/* endpoints (session cookie + CSRF). What the
// backend has no concept of (OTP email verification, MFA challenges, Google
// provider login) degrades honestly per method instead of pretending.

import { api, setCsrf } from "@/lib/api";

let cachedMe = null;

function userFrom(me) {
  if (!me || !me.user) return null;
  return { ...me.user, email: me.user.email, name: me.user.name, id: me.user.id };
}

async function meRequest() {
  try {
    const me = await api("/api/auth/me");
    if (me && me.csrfToken) setCsrf(me.csrfToken);
    cachedMe = me;
    return me;
  } catch (e) {
    if (e && e.status === 401) { cachedMe = null; return { user: null }; }
    throw e;
  }
}

export const db = {
  auth: {
    async hasToken() {
      // cookie-based sessions: a recent /me probe is the closest analogue
      try {
        const me = await meRequest();
        return Boolean(me && me.user);
      } catch { return false; }
    },

    async me() {
      const me = await meRequest();
      if (!me || !me.user) {
        const err = new Error("not authenticated");
        err.status = 401;
        throw err;
      }
      return userFrom(me);
    },

    async login({ email, password }) {
      const res = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      if (res && res.csrfToken) setCsrf(res.csrfToken);
      cachedMe = { user: res.user, csrfToken: res.csrfToken };
      return userFrom(res);
    },

    async logout() {
      try { await api("/api/auth/logout", { method: "POST" }); } catch { /* session gone either way */ }
      cachedMe = null;
    },

    async register() {
      // The backend has no self-registration (owner setup + admin invites).
      const err = new Error("accounts are created by an admin (invite) — self-registration is not available on this backend");
      err.status = 501;
      err.code = "registration_unsupported";
      throw err;
    },

    async verifyOtp() {
      const err = new Error("email OTP verification is not part of this backend");
      err.status = 501;
      err.code = "otp_unsupported";
      throw err;
    },

    async resendOtp() {
      const err = new Error("email OTP verification is not part of this backend");
      err.status = 501;
      err.code = "otp_unsupported";
      throw err;
    },

    async resetPasswordRequest() {
      const err = new Error("password reset emails are not part of this backend — ask an admin to reset your password");
      err.status = 501;
      err.code = "reset_unsupported";
      throw err;
    },

    async resetPassword() {
      const err = new Error("password reset links are not part of this backend — ask an admin to reset your password");
      err.status = 501;
      err.code = "reset_unsupported";
      throw err;
    },

    async redirectToLogin() {
      window.location.href = "/login";
    },

    // No-op on this backend: sessions live in an httpOnly cookie, there is
    // no access token to store. Kept so the MFA flow code paths run.
    async setToken() {},

    async loginWithProvider(provider) {
      const err = new Error(`sign-in with ${provider} is not connected on this backend`);
      err.status = 501;
      err.code = "provider_unsupported";
      throw err;
    },

    // invite flow (what the backend actually offers instead of self-register)
    async inviteInfo(token) {
      return api(`/api/auth/invite/${encodeURIComponent(token)}`);
    },

    async inviteRedeem({ token, password }) {
      const res = await api("/api/auth/invite/redeem", { method: "POST", body: JSON.stringify({ token, password }) });
      const me = await meRequest().catch(() => null);
      return userFrom(me || { user: null }) || res;
    },

    async changePassword({ currentPassword, newPassword }) {
      return api("/api/auth/password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) });
    },
  },
};
