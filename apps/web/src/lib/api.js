"use client";
// API client (ported from the old web's lib/api.ts, JS-ified): same-origin
// fetch through the Next /api proxy, session cookie + CSRF on mutations,
// CSRF self-heal, friendly error text.

let csrfToken = null;

export function setCsrf(token) {
  csrfToken = token || null;
}

export function getCsrf() {
  return csrfToken;
}

export function friendly(msg) {
  const m = String(msg || "").trim();
  if (!m) return "Something went wrong.";
  if (m === "23505" || /duplicate key value violates unique constraint/i.test(m) || /\b23505\b/.test(m)) return "That already exists.";
  if (/violates foreign key constraint/i.test(m)) return "That record is still referenced elsewhere.";
  if (/\b(ffmpeg|ffprobe)\b/i.test(m)) return "The media step failed. Check the server log for the details.";
  if (/timed out/i.test(m)) return "The server took too long — try again.";
  if (/aborted|timeout/i.test(m)) return "The server took too long — try again.";
  if (/fetch failed|network ?error|failed to fetch|ECONNREFUSED/i.test(m)) return "Can't reach the API. Is it running?";
  if (/authentication required|not signed in|session expired|unauthorized/i.test(m)) return "Your session expired — reload to sign in again.";
  if (/forbidden|not allowed|permission/i.test(m)) return "You don't have permission to do that.";
  return m.length > 160 ? m.slice(0, 160) + "…" : m;
}

export async function api(path, init = {}) {
  const method = (init.method || "GET").toUpperCase();
  const headers = {
    accept: "application/json",
    ...((init && init.headers) || {}),
  };
  if (init.body && !headers["content-type"]) {
    const isRawBody =
      (typeof FormData !== "undefined" && init.body instanceof FormData) ||
      (typeof Blob !== "undefined" && init.body instanceof Blob) ||
      init.body instanceof ArrayBuffer ||
      ArrayBuffer.isView(init.body);
    if (!isRawBody) headers["content-type"] = "application/json";
  }
  if (method !== "GET" && method !== "HEAD" && csrfToken) {
    headers["x-csrf-token"] = csrfToken;
  }
  let res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  // CSRF self-heal: session rotated server-side → one retry with a fresh token.
  if (res.status === 403 && method !== "GET" && !(init && init.__csrfRetried)) {
    const text = await res.clone().text().catch(() => "");
    if (/csrf/i.test(text)) {
      const me = await fetch("/api/auth/me", { credentials: "same-origin" }).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (me && me.csrfToken) {
        csrfToken = me.csrfToken;
        headers["x-csrf-token"] = me.csrfToken;
        res = await fetch(path, { ...init, headers, credentials: "same-origin", __csrfRetried: true });
      }
    }
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) {
    const err = new Error(friendly((data && data.error) || `request failed (${res.status})`));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
