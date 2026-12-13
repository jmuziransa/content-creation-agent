import { config } from '../config.mjs';

// One origin policy, two callers (audit BE-09).
//
// Before this module the API answered "is this origin ours?" twice with
// two different answers: the CORS middleware trusted *any* subdomain of
// `trycloudflare.com` and `space-z.ai` with credentials, and the CSRF
// same-origin check had its own hardcoded copy of the same list. Neither
// read configuration, so the only way to run the app on a real domain was
// to edit source — and the only way to stop trusting a third-party tunnel
// service was also to edit source.
//
// Now: loopback in development, plus APP_TRUSTED_ORIGINS, plus the tunnel
// wildcards only behind an explicit ALLOW_TUNNEL_ORIGINS=1. Production
// starts with an empty list: the Next server proxies same-origin requests,
// so a production deployment needs CORS only if it deliberately serves the
// web app from a different origin.

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const TUNNELS = ['*.trycloudflare.com', '*.space-z.ai'];

export function trustedOriginPatterns() {
  const base = config.isProd ? [] : [...LOOPBACK];
  if (config.allowTunnelOrigins) base.push(...TUNNELS);
  return [...new Set([...base, ...config.trustedOrigins])];
}

// Split "host[:port]" — IPv6 literals keep their brackets.
function splitHostPort(value) {
  const v = String(value || '').toLowerCase();
  if (v.startsWith('[')) {
    const close = v.indexOf(']');
    if (close === -1) return { host: v, port: '' };
    return {
      host: v.slice(0, close + 1),
      port: v[close + 1] === ':' ? v.slice(close + 2) : ''
    };
  }
  const colon = v.lastIndexOf(':');
  if (colon === -1) return { host: v, port: '' };
  return { host: v.slice(0, colon), port: v.slice(colon + 1) };
}

function defaultPort(protocol) {
  if (protocol === 'https:') return '443';
  if (protocol === 'http:') return '80';
  return '';
}

// One allowlist entry, parsed.
//
// Operators write the trusted origin in four shapes and every one of them
// has to work:
//
//   studio.example.com         → that host, any port, http or https
//   studio.example.com:8443    → that host on that port, http or https
//   https://studio.example.com → exactly that origin (scheme + default port)
//   *.example.com              → any subdomain of example.com
//
// A bare host ignoring the port is deliberate: the host is the trust
// anchor, and the deployment's port is not always known when the allowlist
// is written. An operator who wants port- or scheme-exactness writes the
// port, or the full origin.
//
// The full-origin form used to be silently broken: "https://studio.example.com"
// contains a colon, so it took the host:port branch and was compared against
// a bare host — it never matched anything, and the operator's most natural
// spelling of "this is our origin" was a no-op.
function parsePattern(raw) {
  const p = String(raw || '').trim().toLowerCase();
  if (!p) return null;
  if (p.startsWith('*.')) return { kind: 'wildcard', suffix: p.slice(1) };
  let scheme = '';
  let rest = p;
  const sep = p.indexOf('://');
  if (sep !== -1) {
    scheme = p.slice(0, sep + 1); // "https:"
    rest = p.slice(sep + 3);
    const slash = rest.indexOf('/');
    if (slash !== -1) rest = rest.slice(0, slash);
  }
  const { host, port } = splitHostPort(rest);
  if (!host) return null;
  return { kind: 'exact', scheme, host, port };
}

export function hostAllowed(host, hostname, patterns = trustedOriginPatterns(), protocol = '') {
  const h = String(host || '').toLowerCase();
  const hn = String(hostname || '').toLowerCase();
  if (!h && !hn) return false;
  const requestPort = splitHostPort(h).port || defaultPort(protocol);
  for (const raw of patterns) {
    const m = parsePattern(raw);
    if (!m) continue;
    if (m.kind === 'wildcard') {
      const suffix = m.suffix; // ".trycloudflare.com"
      if (hn.endsWith(suffix) && hn.length > suffix.length) return true;
      continue;
    }
    if (m.scheme && protocol && m.scheme !== protocol) continue;
    if (m.host !== hn) continue;
    if (m.port) {
      if (m.port !== requestPort) continue;
    } else if (m.scheme) {
      // a full origin without an explicit port means that scheme's default
      if (requestPort !== defaultPort(protocol)) continue;
    }
    return true;
  }
  return false;
}

export function isTrustedOrigin(origin, patterns = trustedOriginPatterns()) {
  if (!origin) return false;
  let url;
  try { url = new URL(origin); } catch { return false; }
  // `null` (sandboxed iframe, file://) and non-http schemes are never ours
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  return hostAllowed(url.host, url.hostname, patterns, url.protocol);
}

// The browser talks to the Next origin; Express only ever sees the proxied
// request, so the raw Host header is 127.0.0.1:4000 while Origin is the
// public origin. Compare the origin against the forwarded host chain as
// well as the configured allowlist.
export function requestHosts(req) {
  const chain = String(req.headers?.['x-forwarded-host'] || '')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  const hosts = [String(req.headers?.host || '').toLowerCase(), ...chain].filter(Boolean);
  // Loopback is a development convenience (the browser talks to
  // localhost:3000 while the API sees 127.0.0.1:4000). Production trusts
  // the real forwarded-host chain and the configured allowlist only —
  // otherwise an Origin of "http://localhost" would be accepted by a
  // production API for no reason.
  if (!config.isProd) hosts.push(...LOOPBACK, 'localhost:3000', 'localhost:4000', '127.0.0.1:3000', '127.0.0.1:4000');
  return new Set(hosts);
}

export function sameOriginAllowed(req, origin, patterns = trustedOriginPatterns()) {
  if (!origin) return true; // same-origin navigations send no Origin on GET
  let url;
  try { url = new URL(origin); } catch { return false; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (requestHosts(req).has(url.host.toLowerCase())) return true;
  return hostAllowed(url.host, url.hostname, patterns, url.protocol);
}
