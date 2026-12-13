"use client";
// TanStack Router -> Next.js navigation shim. Every page/component imports
// Link/useNavigate/useRouterState from here instead of "@tanstack/react-router",
// so the ported JSX stays byte-identical to the Base44 export.

import { useRouter, usePathname, useSearchParams, useParams } from "next/navigation";
import NextLink from "next/link";
import React from "react";

export { useParams };

// TanStack paths use $params ("/channels/$channelId/settings"); Next uses
// [channelId]. Translate so ported `to` strings keep working verbatim.
export function tPath(to) {
  if (!to) return to;
  return String(to).replace(/\$(\w+)/g, (_, name) => `[${name}]`);
}

function buildQuery(search) {
  if (!search) return "";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(search)) {
    if (v === undefined || v === null || v === false) continue;
    params.set(k, v === true ? "" : String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

// TanStack's <Link to search params> → Next's href-only Link. The Base44
// components pass `search` objects and `params` alongside `to`; fold them
// into a plain href. `params` values are interpolated into $name slots
// FIRST (tPath would turn $channelId into a [channelId] dynamic segment,
// which the app router rejects inside <Link>), then any leftover $names
// collapse to Next segments.
export const Link = React.forwardRef(function Link({ to, search, params, href, ...rest }, ref) {
  let target = to || href;
  if (typeof target === "string") {
    if (params && typeof params === "object") {
      for (const [k, v] of Object.entries(params)) {
        target = target.replace(new RegExp(`\\$${k}`, "g"), encodeURIComponent(v));
      }
    }
    target = tPath(target);
    const q = buildQuery(typeof search === "function" ? search({}) : search);
    target = target + q;
  }
  return <NextLink href={target} ref={ref} {...rest} />;
});

// useNavigate({ to, search, replace }) -> Next router push/replace.
// A bare string (navigate("/clips")) is also accepted.
export function useNavigate() {
  const router = useRouter();
  return React.useCallback((opts) => {
    const to = typeof opts === "string" ? opts : opts?.to;
    const search = typeof opts === "object" ? opts?.search : null;
    const params = typeof opts === "object" ? opts?.params : null;
    const replace = typeof opts === "object" ? opts?.replace : false;
    if (!to) return;
    let target = to;
    if (params && typeof params === "object") {
      for (const [k, v] of Object.entries(params)) {
        target = target.replace(new RegExp(`\\$${k}`, "g"), encodeURIComponent(v));
      }
    }
    const url = tPath(target) + buildQuery(typeof search === "function" ? search({}) : search);
    if (replace) router.replace(url);
    else router.push(url);
  }, [router]);
}

// useRouterState({ select }) — the export only selects location.pathname.
export function useRouterState(opts) {
  const pathname = usePathname();
  const select = opts?.select;
  return React.useMemo(() => {
    const state = { location: { pathname } };
    return select ? select(state) : state;
  }, [pathname, select]);
}

// Route.useSearch() equivalent for pages that read validated search params.
export function useSearch() {
  const sp = useSearchParams();
  return React.useMemo(() => {
    const out = {};
    for (const [k, v] of sp.entries()) out[k] = v;
    return out;
  }, [sp]);
}

export { useSearchParams };
