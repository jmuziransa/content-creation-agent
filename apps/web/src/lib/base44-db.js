"use client";
// Base44 `db` compatibility layer. The exported auth components call
// db.auth.hasToken/me/logout/register/verifyOtp/... — every method maps onto
// this backend's real /api/auth/* endpoints (session cookie + CSRF). What the
// backend has no concept of (OTP email verification, MFA challenges, Google
// provider login) degrades honestly per method instead of pretending.

import { api, setCsrf } from "@/lib/api";

function userFrom(me) {
  if (!me || !me.user) return null;
  return { ...me.user, email: me.user.email, name: me.user.name, id: me.user.id };
}

async function meRequest() {
  try {
    const me = await api("/api/auth/me");
    if (me && me.csrfToken) setCsrf(me.csrfToken);
    return me;
  } catch (e) {
    if (e && e.status === 401) return { user: null };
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
      return userFrom(res);
    },

    async logout() {
      try { await api("/api/auth/logout", { method: "POST" }); } catch { /* session gone either way */ }
    },

    // Self-registration: off unless the backend opts in
    // (ENABLE_SELF_REGISTER=1); the API answers with the honest state.
    async register({ email, password, name }) {
      const res = await api("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ email, password, name }),
      });
      if (res && res.csrfToken) setCsrf(res.csrfToken);
      return userFrom(res);
    },

    // The register page's OTP step: this backend has no email OTP — the
    // register call above already logged the user in, so "verify" is a pass
    // through and "resend" is the honest refusal.
    async verifyOtp() { return { ok: true }; },

    async resendOtp() {
      const err = new Error("this backend does not use email verification codes");
      err.status = 501;
      err.code = "otp_unsupported";
      throw err;
    },

    async resetPasswordRequest(email) {
      // Always answers ok — the API never reveals whether the email exists.
      const res = await api("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      return res;
    },

    async resetPassword({ token, password }) {
      return api("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, password }),
      });
    },

    // TOTP factor management (the /mfa page): enroll returns the secret +
    // otpauth URL for the QR; confirm flips it live; unenroll needs a code.
    async mfaEnroll() {
      return api("/api/auth/mfa/enroll", { method: "POST", body: JSON.stringify({}) });
    },

    async mfaConfirm(code) {
      return api("/api/auth/mfa/confirm", { method: "POST", body: JSON.stringify({ code }) });
    },

    async mfaFactors() {
      return api("/api/auth/mfa/factors");
    },

    async mfaUnenroll(code) {
      return api("/api/auth/mfa/unenroll", { method: "POST", body: JSON.stringify({ code }) });
    },

    async redirectToLogin() {
      window.location.href = "/login";
    },

    // No-op on this backend: sessions live in an httpOnly cookie, there is
    // no access token to store. Kept so the MFA flow code paths run.
    async setToken() {},

    // Google OAuth: the backend serves the authorization URL when
    // GOOGLE_CLIENT_ID is set; without it the API's honest 503 surfaces.
    async loginWithProvider(provider, returnTo) {
      if (provider !== "google") {
        const err = new Error(`sign-in with ${provider} is not connected on this backend`);
        err.status = 501;
        err.code = "provider_unsupported";
        throw err;
      }
      const res = await api(`/api/auth/oauth/google?returnTo=${encodeURIComponent(returnTo || "/")}`);
      if (res && res.url) window.location.assign(res.url);
      return res;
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
