import { db } from "@/lib/base44-db";
import { api, setCsrf } from "@/lib/api";

import { getAppParams } from '@/lib/app-params';

const appId = () => getAppParams().appId;

// The app's own MFA: sign-in challenge, enrollment and factor management, against the app's
// /api/apps/<id>/auth/mfa routes. Credentials stay in memory, never in the URL or storage.

const PKCE_KEY = () => `app-mfa-pkce:${appId()}`;
const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export class MfaError extends Error {
  constructor(message, status, retryAfter) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
  // The challenge or grant is gone (expired or used up): sign in again. A 409 is either a concurrent
  // change or the last-method guard; its message says which, so it gets no sign-in link.
  get mustSignInAgain() {
    return this.status === 401;
  }
}

function authPath(suffix) {
  if (!/^[a-f0-9]{24}$/i.test(appId())) throw new Error('Invalid app ID');
  return `/api/apps/${appId()}/auth/${suffix}`;
}

async function request(suffix, { method = 'POST', body, token, headers } = {}) {
  const response = await fetch(authPath(suffix), {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = result.error?.message || result.detail || 'Something went wrong. Try again.';
    throw new MfaError(message, response.status, Number(response.headers.get('Retry-After')) || null);
  }
  return result;
}

// One MFA credential (sign-in challenge, then the management grant) and every call made with it.
// On this backend the challenge token IS the credential: /api/auth/mfa/verify
// takes {challenge, code} (session cookie auth, no bearer), so `call` maps
// the Base44 suffix protocol onto the two real endpoints (verify, resend →
// honest error). Methods the backend does not have answer 501-shaped
// errors the cards already render.
export function mfaSession(challenge) {
  const challengeToken = challenge?.challenge || challenge?.mfa_session_token;
  const call = async (suffix, body) => {
    if (suffix === 'verify') {
      const result = await api('/api/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ challenge: challengeToken, code: body?.code })
      });
      if (result && result.csrfToken) setCsrf(result.csrfToken);
      return result;
    }
    if (suffix === 'resend') {
      const err = new Error('TOTP codes come from your authenticator app — there is nothing to resend');
      err.status = 501;
      throw err;
    }
    const err = new Error('this backend only supports authenticator-app (TOTP) MFA');
    err.status = 501;
    throw err;
  };
  return {
    // Sign-in with an enrolled method. method: 'totp' (sms is not offered here)
    verify: (code, method, rememberDevice) => call('verify', { code, method, remember_device: rememberDevice }),
    sendSignInCode: () => call('resend'),
    // Enrollment, and adding or replacing a method during management.
    setupAuthenticator: () => db.auth.mfaEnroll(),
    confirmAuthenticator: (code) => db.auth.mfaConfirm(code),
    sendPhoneCode: () => call('sms/send-code'),
    confirmPhone: () => call('sms/verify'),
    // Management only.
    status: () => db.auth.mfaFactors(),
    sendProofCode: () => call('sms/send-code'),
    removeMethod: () => call('disable'),
    forgetDevices: () => call('trusted-devices/clear'),
  };
}

// Password sign-in that opens factor management instead of signing in.
export function signInToManageMfa(email, password) {
  return request('login', { body: { email, password }, headers: { 'X-App-Mfa-Action': 'manage' } });
}

let resumed;

// Picks up the challenge a social or SSO sign-in sends back to /mfa?mfa_code=…
export function resumeMfa() {
  // The code works once, so a second call (e.g. React StrictMode) reuses the first exchange.
  resumed ||= (async () => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('mfa_code');
    if (!code) return null;
    const verifier = sessionStorage.getItem(PKCE_KEY());
    sessionStorage.removeItem(PKCE_KEY());
    params.delete('mfa_code');
    const rest = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
    const result = await request('mfa/exchange', { body: { code, code_verifier: verifier } });
    if (result.access_token) db.auth.setToken(result.access_token);
    return result;
  })();
  return resumed;
}

const isInAppBrowser = () => /LinkedIn|Twitter/i.test(navigator.userAgent);

// The app's sign-in settings: auth_config holds mfa_policy and the enabled sign-in methods.
export async function loadSignInOptions() {
  const response = await fetch(`/api/apps/public/login-info/by-id/${appId()}`);
  if (!response.ok) throw new Error('Unable to load sign-in options');
  return response.json();
}

// provider: 'google' | 'microsoft' | 'facebook' | 'apple' | 'sso'. With manage, the sign-in opens
// factor management. Returns to this app's /mfa page when MFA is needed.
export async function signInWithProvider(provider, returnTo, { manage = false } = {}) {
  const info = await loadSignInOptions();
  // Enterprise SSO sign-in is exempt from Base44 MFA; only managing factors asks for it.
  if (!manage && (info.auth_config?.mfa_policy !== 'required' || provider === 'sso')) {
    return db.auth.loginWithProvider(provider, returnTo);
  }
  if (isInAppBrowser()) {
    // In-app browsers hand sign-in to the system browser through the platform's MFA page.
    const url = new URL('/auth/mfa', window.location.origin);
    url.search = new URLSearchParams({ app_id: appId(), oauth_start: provider, from_url: returnTo, ...(manage ? { security: '1' } : {}) });
    window.location.assign(url.href);
    return;
  }
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  sessionStorage.setItem(PKCE_KEY(), verifier);
  const workspaceSso = provider === 'sso' && info.auth_config?.use_workspace_sso && info.organization_id;
  const path = provider === 'sso'
    ? (workspaceSso ? `/api/apps/${info.organization_id}/${appId()}/auth/sso/login` : `/api/apps/${appId()}/auth/sso/login`)
    : `/api/apps/auth${provider === 'google' ? '' : `/${provider}`}/login`;
  const url = new URL(path, window.location.origin);
  url.search = new URLSearchParams({
    from_url: new URL(returnTo, window.location.origin).href,
    ...(workspaceSso ? {} : { app_id: appId() }),
    ...(manage ? { app_mfa_action: 'manage' } : {}),
    app_mfa_code_challenge: challenge,
    app_mfa_return: '/mfa',
  });
  window.location.assign(url.href);
}

// After MFA: a popup sign-in hands the session to the window that opened it; otherwise go on.
export function finishSignIn(accessToken, returnTo) {
  if (new URLSearchParams(window.location.search).get('popup') === '1' && window.opener) {
    window.opener.postMessage({ access_token: accessToken }, window.location.origin);
    window.close();
    return;
  }
  window.location.href = returnTo;
}
