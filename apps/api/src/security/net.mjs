import net from 'node:net';
import dns from 'node:dns/promises';

// Outbound-URL guard.
//
// The server fetches URLs that people type in: a clip's source, a webhook's
// receiver, an OAuth callback target. If the URL can point at the server's
// own network, the fetch becomes an SSRF probe — the cloud metadata
// endpoint (169.254.169.254), the database's private address, a service on
// the Docker network that has no authentication.
//
// One rule, one place: a URL the server will fetch on a user's behalf must
// resolve to a public address. Self-hosted setups that genuinely want to
// deliver a webhook to a service on their own network can say so with
// ALLOW_PRIVATE_WEBHOOK_TARGETS=1 — the same "explicit opt-in" pattern the
// origin allowlist uses. The default is closed.

export function isPrivateIp(ip) {
  const addr = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!addr) return true;
  if (net.isIPv6(addr)) {
    // an IPv4-mapped address (::ffff:127.0.0.1) is judged as the IPv4 it is
    const mapped = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    if (addr === '::' || addr === '::1') return true;
    // unique-local (fc00::/7) and link-local (fe80::/10)
    if (/^f[cd]/.test(addr)) return true;
    if (/^fe[89ab]/.test(addr)) return true;
    // every other IPv6 address is refused: the callers here reach public
    // endpoints over v4, and "fail closed" beats a rare v6-only receiver
    return true;
  }
  if (!net.isIPv4(addr)) return true;
  return (
    /^10\./.test(addr) ||
    /^127\./.test(addr) ||
    /^169\.254\./.test(addr) ||       // link-local + cloud metadata
    /^192\.168\./.test(addr) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(addr) ||
    addr === '0.0.0.0' ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(addr) || // CGNAT
    /^198\.(18|19)\./.test(addr) ||   // benchmarking
    /^192\.0\.2\./.test(addr) ||      // documentation
    /^198\.51\.100\./.test(addr) ||
    /^203\.0\.113\./.test(addr) ||
    /^224\./.test(addr) ||            // multicast
    /^240\./.test(addr)               // reserved
  );
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/**
 * Resolve a URL's host and refuse anything on the server's own network.
 *
 * `resolve: false` checks only what can be known without a DNS round trip
 * (a literal IP address, the protocol). That is what a registration-time
 * check uses: it must work on a host with no DNS, and a hostname that
 * cannot be resolved yet may still be fine later.
 *
 * @param {string} rawUrl
 * @param {{ allowPrivate?: boolean, resolve?: boolean, message?: string }} opts
 * @returns {Promise<URL>}
 */
export async function assertPublicHttpUrl(rawUrl, { allowPrivate = false, resolve = true, message = 'that host is not reachable from this server' } = {}) {
  let u;
  try { u = new URL(String(rawUrl || '')); } catch { throw httpError(400, 'not a valid URL'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw httpError(400, 'url must be a http(s) URL');
  if (allowPrivate) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  // a literal address needs no DNS: judge it now
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw httpError(400, message);
    return u;
  }
  if (!resolve) return u;
  let addresses;
  try { addresses = await dns.lookup(host, { all: true }); }
  catch { throw httpError(400, `could not resolve ${host}`); }
  if (!addresses.length) throw httpError(400, `could not resolve ${host}`);
  for (const a of addresses) {
    if (isPrivateIp(a.address)) throw httpError(400, message);
  }
  return u;
}

/**
 * fetch that keeps every hop on the public internet: redirects are followed
 * by hand and each target is checked, so a public host cannot bounce the
 * request to 169.254.169.254.
 */
export async function safeFetch(fetchImpl, rawUrl, init = {}, { allowPrivate = false, maxHops = 3 } = {}) {
  let current = String(rawUrl || '');
  for (let hop = 0; hop <= maxHops; hop++) {
    const u = await assertPublicHttpUrl(current, { allowPrivate });
    const res = await fetchImpl(u.toString(), { ...init, redirect: 'manual' });
    const location = res.headers?.get?.('location');
    if (location && [301, 302, 303, 307, 308].includes(res.status)) {
      try { res.body?.cancel?.(); } catch { /* the body is not worth keeping */ }
      current = new URL(location, u).toString();
      continue;
    }
    return res;
  }
  throw httpError(400, 'too many redirects');
}
