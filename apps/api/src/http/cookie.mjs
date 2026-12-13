import { config } from '../config.mjs';

// Session cookie helpers: httpOnly `sid`, SameSite=Lax, Secure in prod.
//
// `expiresAt` is the session row's absolute deadline. Rotation passes it so
// the cookie dies when the row does — a rotated session keeps the expiry it
// was issued with, and the browser must not be told to keep presenting a
// credential the server has already retired.
//
// In dev behind the Next.js proxy, the API sees 127.0.0.1:4000 but the
// browser talks to localhost:3000 (or 127.0.0.1:3000). The cookie must be
// scoped to the frontend's host, not the API's. We read the real host from
// the forwarded headers when available, falling back to the request host.
function cookieDomain(req) {
  // Next.js proxy sends the original Host as x-forwarded-host
  const forwarded = req.headers['x-forwarded-host'];
  if (forwarded) {
    const host = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    const hostname = host.split(':')[0];
    // Don't set a domain for IP addresses or localhost — let the browser
    // default to the exact host the response came from (which matches the
    // frontend's origin when accessed via the same host).
    if (hostname === 'localhost' || hostname === '127.0.0.1' || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
      return undefined;
    }
    return hostname;
  }
  const host = req.headers.host;
  if (host) {
    const hostname = host.split(':')[0];
    if (hostname === 'localhost' || hostname === '127.0.0.1' || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
      return undefined;
    }
    return hostname;
  }
  return undefined;
}

// The origin the *browser* used, not the one the API was reached on. Behind a
// TLS-terminating proxy (Next rewrite in dev, tunnel, load balancer) Express
// sees plain HTTP and `req.secure` is false, so an HTTPS session would be
// issued without `Secure`. Trust the forwarded proto / Forwarded header in
// that case, and keep production always-Secure regardless of what is claimed.
function isSecureRequest(req) {
  if (!req) return config.isProd;
  if (config.isProd) return true;
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  const value = Array.isArray(proto) ? proto[0] : proto;
  if (typeof value === 'string' && value.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  const forwarded = req.headers.forwarded;
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return typeof raw === 'string' && /\bproto=https\b/i.test(raw);
}

export function setSessionCookie(res, token, expiresAt, req) {
  const remaining = expiresAt ? new Date(expiresAt).getTime() - Date.now() : NaN;
  const maxAge = Number.isFinite(remaining)
    ? Math.max(0, remaining)
    : config.sessionTtlHours * 3600_000;
  const domain = req ? cookieDomain(req) : undefined;
  res.cookie('sid', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    maxAge,
    path: '/',
    ...(domain ? { domain } : {})
  });
}

// Clearing a cookie only works when the attributes match the ones used to set
// it: a browser ignores a deletion that omits a `Domain` the cookie was
// created with, and mismatched `Secure`/`SameSite` behaves the same way. So
// logout reuses the exact scope and flags instead of `{ path: '/' }`.
export function clearSessionCookie(res, req) {
  const domain = req ? cookieDomain(req) : undefined;
  const options = {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    ...(domain ? { domain } : {})
  };
  res.clearCookie('sid', options);
}
