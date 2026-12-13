import { db } from "@/lib/base44-db";
import { api, setCsrf } from "@/lib/api";

import { getAppParams } from "@/lib/app-params";

const appId = () => getAppParams().appId;

function authPath(suffix) {
  if (!/^[a-f0-9]{24}$/i.test(appId())) throw new Error("Invalid app ID");
  return `/api/apps/${appId()}/auth/${suffix}`;
}

async function post(suffix, body, token) {
  const response = await fetch(authPath(suffix), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || result.detail || "Unable to sign in");
  return result;
}

// Sign-in on THIS backend: the real /api/auth/login (session cookie + CSRF).
// If the account has a confirmed TOTP factor the API answers with a
// challenge instead of a session — reshaped into the fields MfaFlow reads
// (next_step/mfa_methods/mfa_session_token) so the ported card renders
// unmodified.
export async function loginWithMfa(email, password) {
  const result = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  if (result && result.mfaRequired) {
    return {
      mfa_required: true,
      next_step: "verify",
      mfa_methods: ["totp"],
      challenge: result.challenge,
      mfa_session_token: result.challenge,
    };
  }
  if (result && result.csrfToken) setCsrf(result.csrfToken);
  if (result && result.access_token) db.auth.setToken(result.access_token);
  return result;
}

export async function continueMfa(result, returnTo) {
  const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const { code } = await post("mfa/handoff", { code_challenge: challenge }, result.mfa_session_token);
  sessionStorage.setItem(`app-mfa-pkce:${appId()}`, verifier);
  const url = new URL("/auth/mfa", window.location.origin);
  url.search = new URLSearchParams({ app_id: appId(), mfa_code: code, from_url: returnTo });
  window.location.assign(url.href);
}

// provider: "google" | "microsoft" | "facebook" | "apple"
export async function loginWithSocial(provider, returnTo) {
  const response = await fetch(`/api/apps/public/login-info/by-id/${appId()}`);
  if (!response.ok) throw new Error("Unable to load sign-in options");
  const info = await response.json();
  if (info.auth_config?.mfa_policy !== "required") return db.auth.loginWithProvider(provider, returnTo);
  const url = new URL("/auth/mfa", window.location.origin);
  url.search = new URLSearchParams({ app_id: appId(), oauth_start: provider, from_url: returnTo });
  window.location.assign(url.href);
}

export function loginWithGoogle(returnTo) {
  return loginWithSocial("google", returnTo);
}
