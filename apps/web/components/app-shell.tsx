"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api, useApi, timeAgo } from "@/lib/api";

// Left side navigation (plan §12.1 revised): studio nav + channels with a
// collapsible per-channel section + notification bell dropdown + user block.
// One lime surface rule: the brand square and the single primary CTA only.

export interface ChannelSummary {
  id: string;
  name: string;
  slug: string;
  mode_id: string;
  status: string;
}

const MAIN_NAV = [
  { href: "/overview", label: "Overview", icon: "◈" },
  { href: "/notifications", label: "Notifications", icon: "●" },
  { href: "/settings/providers", label: "Settings", icon: "⚙" }
];

export const CHANNEL_PAGES = [
  ["overview", "Overview"],
  ["pipeline", "Pipeline"],
  ["calendar", "Calendar"],
  ["analytics", "Analytics"],
  ["engagement", "Engagement"],
  ["readiness", "Readiness"],
  ["settings", "Settings"]
] as const;

export function AppShell({ channels, children }: { channels: ChannelSummary[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  // current channel (if any) from the URL
  const m = pathname.match(/^\/channels\/([^/]+)(?:\/(.*))?/);
  const currentChannelId = m?.[1] || null;

  // close the mobile drawer on navigation
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  return (
    <div className="min-h-screen bg-[#110e08] text-white">
      {/* mobile top bar */}
      <div className="lg:hidden sticky top-0 z-40 h-14 border-b border-[#35322d] bg-[#110e08] flex items-center gap-3 px-4">
        <button aria-label="Open navigation" className="w-10 h-10 grid place-items-center rounded-lg hover:bg-[#1c180d]" onClick={() => setMobileOpen(true)}>☰</button>
        <Link href="/overview" className="flex items-center gap-2">
          <span className="grid place-items-center w-7 h-7 rounded-lg bg-[#ccff00] text-[#110e08] font-bold text-xs">C</span>
          <span className="t-body-md">Content Studio</span>
        </Link>
      </div>

      {/* sidebar */}
      <aside className={`${mobileOpen ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0 fixed top-0 left-0 z-50 h-full w-[264px] bg-[#16120c] border-r border-[#35322d] flex flex-col transition-transform duration-200`}>
        {/* brand */}
        <div className="h-16 flex items-center gap-2.5 px-5 shrink-0">
          <span className="grid place-items-center w-8 h-8 rounded-[10px] bg-[#ccff00] text-[#110e08] font-bold text-sm">C</span>
          <span className="t-body-md text-white hidden sm:block">Content Studio</span>
          <button aria-label="Close navigation" className="ml-auto lg:hidden w-8 h-8 grid place-items-center rounded-lg hover:bg-[#1c180d] t-body-md" onClick={() => setMobileOpen(false)}>✕</button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-4 flex flex-col gap-5">
          {/* notifications */}
          <NotificationBell />

          {/* main nav */}
          <nav className="flex flex-col gap-0.5">
            {MAIN_NAV.map(item => {
              const active = item.href === "/overview"
                ? pathname === "/overview" || pathname === "/"
                : pathname.startsWith(item.href.split("/").slice(0, 2).join("/"));
              return (
                <Link key={item.href} href={item.href} className={`nav-link flex items-center gap-3 px-3 py-2.5 rounded-lg t-body-md ${active ? "bg-[#1c180d] text-white" : "text-[#d9d9d9] hover:bg-[#1c180d]"}`}>
                  <span className="text-[#8a8781] w-4 text-center">{item.icon}</span>{item.label}
                </Link>
              );
            })}
          </nav>

          {/* channels */}
          <div>
            <div className="flex items-center justify-between px-3 mb-1.5">
              <span className="t-caption text-[#8a8781] uppercase tracking-wider">Channels</span>
              <Link href="/channels/new" className="t-caption a-lime">+ add</Link>
            </div>
            <nav className="flex flex-col gap-0.5">
              {channels.length === 0 && <p className="t-caption text-[#8a8781] px-3 py-2">No channels yet.</p>}
              {channels.map(c => (
                <ChannelNavItem key={c.id} c={c} activeId={currentChannelId} />
              ))}
            </nav>
          </div>
        </div>

        {/* user block */}
        <UserBlock onLogout={logout} />
      </aside>

      {/* mobile backdrop */}
      {mobileOpen && <div className="lg:hidden fixed inset-0 bg-black/60 z-40" onClick={() => setMobileOpen(false)} />}

      {/* main content */}
      <div className="lg:pl-[264px] min-h-screen">
        {children}
      </div>
    </div>
  );
}

/* ── Channel nav item with collapsible channel sections ─────────────── */

function ChannelNavItem({ c, activeId }: { c: ChannelSummary; activeId: string | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // auto-expand when this channel is active
  useEffect(() => { if (activeId === c.id) setOpen(true); }, [activeId, c.id]);

  const isActive = activeId === c.id;
  const onChannelPage = isActive && pathname.startsWith(`/channels/${c.id}/`);

  function hrefFor(page: string) {
    return `/channels/${c.id}/${page}`;
  }

  return (
    <div>
      <div className={`flex items-center rounded-lg ${isActive ? "bg-[#1c180d]" : "hover:bg-[#1c180d]"}`}>
        <Link href={hrefFor("overview")} className="flex items-center gap-2.5 flex-1 min-w-0 px-3 py-2.5">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${c.status === "active" ? "bg-[#ccff00]" : "bg-[#4d4a46]"}`} />
          <span className={`t-body-md truncate ${isActive ? "text-white" : "text-[#d9d9d9]"}`}>{c.name}</span>
        </Link>
        {isActive && (
          <button aria-label={`Toggle ${c.name} section`} className="w-8 h-8 mr-1 grid place-items-center rounded-lg hover:bg-[#110e08] text-[#8a8781] t-caption" onClick={() => setOpen(o => !o)}>
            {open ? "▾" : "▸"}
          </button>
        )}
      </div>
      {isActive && open && (
        <nav className="flex flex-col gap-0.5 mt-0.5 mb-2 ml-4 border-l border-[#35322d] pl-1">
          {CHANNEL_PAGES.map(([slug, label]) => {
            const href = hrefFor(slug);
            const active = onChannelPage && pathname.startsWith(href);
            return (
              <Link key={slug} href={href} className={`px-3 py-2 rounded-lg t-body-md ${active ? "text-[#ccff00] bg-[#1c180d]" : "text-[#8a8781] hover:text-[#d9d9d9] hover:bg-[#1c180d]"}`}>
                {label}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}

/* ── Notification bell + dropdown of the latest items ────────────────── */

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { data, refresh } = useApi<any>("/api/notifications");
  const items = (data?.notifications || []).slice(0, 6);
  const unread = (data?.notifications || []).filter((n: any) => n.status === "unread").length;

  // poll for new notifications
  useEffect(() => {
    const t = setInterval(refresh, 30_000);
    return () => clearInterval(t);
  }, [refresh]);

  // close on outside click
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  async function markRead(id: string) {
    try {
      await api(`/api/notifications/${id}/read`, { method: "POST" });
      refresh();
    } catch { /* leave unread */ }
  }

  return (
    <div ref={ref} className="relative px-1">
      <button
        onClick={() => setOpen(o => !o)}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg t-body-md ${open ? "bg-[#1c180d] text-white" : "text-[#d9d9d9] hover:bg-[#1c180d]"}`}
      >
        <span className="relative inline-flex w-4 justify-center">
          🔔
          {unread > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#ff6b5e] text-[#110e08] text-[10px] font-bold grid place-items-center">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </span>
        Notifications
        {unread > 0 && <span className="ml-auto t-caption text-[#ccff00]">{unread} new</span>}
      </button>

      {open && (
        <div className="absolute left-3 right-3 mt-2 card p-3 shadow-2xl z-50 bg-[#16120c]">
          <div className="flex items-center justify-between mb-2">
            <span className="t-caption uppercase tracking-wider text-[#8a8781]">Latest</span>
            <Link href="/notifications" onClick={() => setOpen(false)} className="t-caption a-lime">More →</Link>
          </div>
          {items.length === 0 ? (
            <p className="t-caption py-3">No notifications yet.</p>
          ) : (
            <div className="flex flex-col">
              {items.map((n: any) => (
                <button
                  key={n.id}
                  onClick={() => markRead(n.id)}
                  className={`text-left px-2 py-2 rounded-lg hover:bg-[#1c180d] ${n.status === "unread" ? "bg-[#1c180d]/60" : "opacity-60"}`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${n.level === "error" ? "bg-[#ff6b5e]" : n.level === "warn" ? "bg-[#e8b35a]" : n.level === "success" ? "bg-[#9bd94e]" : "bg-[#4d4a46]"}`} />
                    <span className="t-caption text-white truncate">{n.title}</span>
                    <span className="t-caption ml-auto shrink-0">{timeAgo(n.created_at)}</span>
                  </div>
                  <p className="t-caption text-[#8a8781] truncate mt-0.5">{n.message}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── User block ─────────────────────────────────────────────────────── */

function UserBlock({ onLogout }: { onLogout: () => void }) {
  const { data: me } = useApi<any>("/api/auth/me");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const email = me?.user?.email || "";
  const name = me?.user?.name || email;

  return (
    <div ref={ref} className="relative border-t border-[#35322d] p-3 shrink-0">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-[#1c180d]">
        <span className="w-8 h-8 rounded-full bg-[#35322d] grid place-items-center text-xs text-white shrink-0">
          {(name || "?").slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 text-left">
          <span className="t-body-md text-white block truncate">{name}</span>
          <span className="t-caption text-[#8a8781]">{me?.user?.role}</span>
        </span>
        <span className="ml-auto t-caption text-[#8a8781]">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="absolute bottom-full left-3 right-3 mb-2 card p-2 shadow-2xl bg-[#16120c]">
          <div className="px-3 py-2">
            <div className="t-body-md text-white truncate">{email}</div>
            <div className="t-caption">role: {me?.user?.role}</div>
          </div>
          <div className="h-px bg-[#35322d] my-1" />
          {[
            ["/settings/providers", "Providers"],
            ["/settings/prompts", "Prompt registry"],
            ["/settings/webhooks", "Webhooks"],
            ["/settings/users", "Users & access"],
            ["/settings/audit", "Audit log"]
          ].map(([href, label]) => (
            <Link key={href} href={href} onClick={() => setOpen(false)} className="block px-3 py-2 rounded-lg hover:bg-[#1c180d] t-body-md text-[#d9d9d9]">{label}</Link>
          ))}
          <div className="h-px bg-[#35322d] my-1" />
          <button onClick={onLogout} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1c180d] t-body-md text-[#d9d9d9]">Log out</button>
        </div>
      )}
    </div>
  );
}
