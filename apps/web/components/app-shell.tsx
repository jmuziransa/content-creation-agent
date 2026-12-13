"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api, useApi, usePollSubscription, timeAgo, onNotificationsChanged, emitNotificationsChanged } from "@/lib/api";
import { clearAuthCache } from "@/components/auth-gate";
import { levelLabel, levelDotClass } from "@/lib/levels";
import { useLiveNotifications } from "@/lib/live-notifications";

// App shell v2 (user-directed layout):
//   • Left side nav, COLLAPSIBLE (wide ⇄ icon-only). Brand on top, then
//     Overview + Notifications, then the plain channel list — no channel
//     sub-menus in the sidebar (they live in the channel page header).
//   • A slim sticky TOP BAR: the notification bell lives at the top-right
//     (badge + collapsible dropdown of the latest items, "More →" for the
//     full inbox) — like the old top nav.
//   • User block at the bottom: Providers, Prompt registry, Users & access,
//     Audit log, Settings, Log out (Settings is an option AFTER audit log).

export interface ChannelSummary {
  id: string;
  name: string;
  slug: string;
  mode_id: string;
  status: string;
}

const MAIN_NAV = [
  { href: "/overview", label: "Overview", icon: "grid" },
  { href: "/clips", label: "Clip Studio", icon: "clapper" },
  { href: "/notifications", label: "Notifications", icon: "bell" },
  { href: "/inspiration", label: "Inspiration", icon: "bulb" }
] as const;

/* Distinctive sidebar icons (QA round 2): grid → dashboard, clapperboard →
   video editing, bell → notifications, lightbulb → ideas. Stroke uses
   currentColor so the lime accent and active states keep working. */
function NavIcon({ name }: { name: string }) {
  const svg = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", "aria-hidden": true } as const;
  if (name === "grid") return (
    <svg {...svg}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M13.5 13.5h7v7h-7z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
  if (name === "clapper") return (
    <svg {...svg}>
      <path d="M4 9v10a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19V9" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M4.4 4.6l15.2 2.3M6.8 4.9l2.3 3.9M11.9 5.7l2.3 3.9M17 6.5l2 3.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
  if (name === "bell") return (
    <svg {...svg}>
      <path d="M12 3a6 6 0 0 0-6 6v3.5l-1.6 3.2a1 1 0 0 0 .9 1.4h13.4a1 1 0 0 0 .9-1.4L18 12.5V9a6 6 0 0 0-6-6Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M9.5 19a2.5 2.5 0 0 0 5 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
  return (
    <svg {...svg}>
      <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M9.5 19h5M10.5 21.5h3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** The user-block quick menu — Settings sits AFTER Audit log. */
const USER_MENU: Array<[string, string]> = [
  ["/settings/providers", "Providers"],
  ["/settings/prompts", "Prompt registry"],
  ["/settings/readiness", "Readiness"],
  ["/settings/users", "Users & access"],
  ["/settings/audit", "Audit log"],
  ["/settings", "Settings"]
];

export function AppShell({ channels, children }: { channels: ChannelSummary[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  // audit BE-17: the app now actually subscribes to the notification stream
  // the API has been serving. A live event refreshes every mounted copy of
  // the notification list, and an error-level event is worth interrupting
  // for — it says a publish died or a provider started failing.
  const [liveAlert, setLiveAlert] = useState<{ title: string; message?: string } | null>(null);

  // current channel (if any) from the URL
  const m = pathname.match(/^\/channels\/([^/]+)(?:\/(.*))?/);
  const currentChannelId = m?.[1] || null;
  const currentChannel = channels.find(c => c.id === currentChannelId) || null;

  // close the mobile drawer on navigation
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  useLiveNotifications((n) => {
    emitNotificationsChanged();
    if (n.level === "error") setLiveAlert({ title: n.title, message: n.message });
  });

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    clearAuthCache(); // the cached session must not gate any page after logout
    router.replace("/login");
  }

  const railWidth = collapsed ? "lg:w-[72px]" : "lg:w-[264px]";
  const contentPad = collapsed ? "lg:pl-[72px]" : "lg:pl-[264px]";

  return (
    <div className="min-h-screen bg-canvas text-white">
      {/* live error banner — the SSE event this browser received */}
      {liveAlert && (
        <div role="alert" className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] w-[min(560px,92vw)] card p-4 border border-error/40 bg-canvas-raised shadow-2xl flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="t-body-md text-error">{liveAlert.title}</p>
            {liveAlert.message && <p className="t-caption text-on-canvas-subdued mt-1">{liveAlert.message}</p>}
          </div>
          <button aria-label="dismiss alert" className="t-caption text-ink-subdued" onClick={() => setLiveAlert(null)}>✕</button>
        </div>
      )}
      {/* mobile top bar */}
      <div className="lg:hidden sticky top-0 z-40 h-14 border-b border-hairline bg-canvas flex items-center gap-3 px-4">
        <button aria-label="Open navigation" className="w-10 h-10 grid place-items-center rounded-lg hover:bg-canvas-deep" onClick={() => setMobileOpen(true)}>☰</button>
        <Link href="/overview" className="flex items-center gap-2">
          <span className="grid place-items-center w-7 h-7 rounded-lg bg-primary text-canvas font-bold text-xs">C</span>
          <span className="t-body-md">Content Studio</span>
        </Link>
      </div>

      {/* sidebar */}
      <aside className={`${mobileOpen ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0 fixed top-0 left-0 z-50 h-full ${railWidth} bg-canvas-raised border-r border-hairline flex flex-col transition-[transform,width] duration-200`}>
        {/* brand + collapse toggle */}
        <div className="h-16 flex items-center gap-2.5 px-4 shrink-0">
          <Link href="/overview" aria-label="Content Studio home" className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="grid place-items-center w-8 h-8 rounded-[10px] bg-primary text-canvas font-bold text-sm shrink-0">C</span>
            {!collapsed && <span className="t-body-md text-white truncate hidden sm:block">Content Studio</span>}
          </Link>
          <button
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand" : "Collapse"}
            className="hidden lg:grid w-8 h-8 place-items-center rounded-lg hover:bg-canvas-deep t-body-md text-ink-subdued"
            onClick={() => setCollapsed(c => !c)}
          >
            {collapsed ? "»" : "«"}
          </button>
          <button aria-label="Close navigation" className="lg:hidden w-8 h-8 grid place-items-center rounded-lg hover:bg-canvas-deep t-body-md" onClick={() => setMobileOpen(false)}>✕</button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-4 flex flex-col gap-5">
          {/* main nav */}
          <nav className="flex flex-col gap-0.5">
            {MAIN_NAV.map(item => {
              const active = item.href === "/overview"
                ? pathname === "/overview" || pathname === "/"
                : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  className={`nav-link flex items-center ${collapsed ? "justify-center px-0" : "gap-3 px-3"} py-2.5 rounded-lg t-body-md ${active ? "bg-canvas-deep text-white" : "text-on-canvas-subdued hover:bg-canvas-deep"}`}
                >
                  <span className="text-primary w-4 grid place-items-center shrink-0"><NavIcon name={item.icon} /></span>
                  {!collapsed && item.label}
                </Link>
              );
            })}
          </nav>

          {/* channels — plain list; the per-channel sections live in the channel page header */}
          <div className="min-w-0">
            <div className={`flex items-center ${collapsed ? "justify-center" : "justify-between"} px-3 mb-1.5`}>
              {!collapsed && <span className="t-caption text-ink-subdued uppercase tracking-wider">Channels</span>}
              {!collapsed && <Link href="/channels/new" className="t-caption a-lime">+ add</Link>}
              {collapsed && <span className="t-caption text-ink-subdued uppercase" title="Channels">≡</span>}
            </div>
            <nav className="flex flex-col gap-0.5">
              {channels.length === 0 && !collapsed && <p className="t-caption text-ink-subdued px-3 py-2">No channels yet.</p>}
              {channels.map(c => {
                const isActive = currentChannelId === c.id;
                return (
                  <Link
                    key={c.id}
                    href={`/channels/${c.id}/overview`}
                    title={c.name}
                    className={`flex items-center ${collapsed ? "justify-center px-0" : "gap-2.5 px-3"} py-2.5 rounded-lg t-body-md min-w-0 ${isActive ? "bg-canvas-deep text-white" : "text-on-canvas-subdued hover:bg-canvas-deep"}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${c.status === "active" ? "bg-primary" : "bg-hairline-warm"}`} />
                    {!collapsed && <span className="truncate">{c.name}</span>}
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>

        {/* user block */}
        <UserBlock collapsed={collapsed} onLogout={logout} />
      </aside>

      {/* mobile backdrop */}
      {mobileOpen && <div className="lg:hidden fixed inset-0 bg-black/60 z-40" onClick={() => setMobileOpen(false)} />}

      {/* main column: slim top bar (bell) + page */}
      <div className={`${contentPad} min-h-screen flex flex-col`}>
        <TopBar channelName={currentChannel?.name || null} />
        <div className="flex-1">{children}</div>
      </div>
    </div>
  );
}

/* ── Slim sticky top bar: context on the left, notification bell top-right ── */

function TopBar({ channelName }: { channelName: string | null }) {
  const pathname = usePathname();
  const label = channelName
    ? `channel · ${channelName}`
    : pathname.startsWith("/settings")
      ? "settings"
      : pathname.startsWith("/notifications")
        ? "notifications"
        : "studio";

  return (
    <header className="sticky top-0 z-30 h-12 border-b border-hairline bg-canvas/95 backdrop-blur flex items-center justify-between px-5">
      <span className="t-caption text-ink-subdued capitalize truncate">{label}</span>
      <NotificationBell compact />
    </header>
  );
}

/* ── Notification bell + dropdown (top-right, collapsible) ──────────── */

export function NotificationBell({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { data, refresh } = useApi<any>("/api/notifications");
  const items = (data?.notifications || []).slice(0, 6);
  const unread = (data?.notifications || []).filter((n: any) => n.status === "unread").length;

  // poll for new notifications (shared timer — the bell is mounted on every
  // page, so it used to be one interval per rendered shell)
  usePollSubscription("/api/notifications", 30_000, refresh);

  // instant badge updates when a notification is marked read anywhere
  // (inbox page, this dropdown, overview) — no page refresh needed
  useEffect(() => onNotificationsChanged(refresh), [refresh]);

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

  // clicking a dropdown row marks it read and — when it is channel-scoped —
  // deep-links to the right channel page (QA round 2)
  async function openItem(n: any) {
    markRead(n.id).catch(() => {});
    if (n.channel_id) {
      setOpen(false);
      router.push(String(n.type || "").includes("review")
        ? `/channels/${n.channel_id}/pipeline`
        : `/channels/${n.channel_id}/overview`);
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen(o => !o)}
        className={`${compact ? "w-10 h-10" : "w-full flex items-center gap-3 px-3 py-2.5"} grid place-items-center rounded-lg t-body-md ${compact ? "hover:bg-canvas-deep" : open ? "bg-canvas-deep text-white" : "text-on-canvas-subdued hover:bg-canvas-deep"}`}
      >
        <span className="relative inline-flex justify-center">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 3a6 6 0 0 0-6 6v3.5l-1.6 3.2a1 1 0 0 0 .9 1.4h13.4a1 1 0 0 0 .9-1.4L18 12.5V9a6 6 0 0 0-6-6Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/>
            <path d="M9.5 19a2.5 2.5 0 0 0 5 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
          </svg>
          {unread > 0 && (
            <span aria-hidden="true" className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-error text-canvas text-[10px] font-bold grid place-items-center">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </span>
        {!compact && <span className="text-on-canvas-subdued">Notifications</span>}
      </button>

      {open && (
        <div className={`${compact ? "right-0 w-[340px]" : "left-0 right-0"} absolute mt-2 card p-3 shadow-2xl z-50 bg-canvas-raised border border-hairline rounded-xl`}>
          <div className="flex items-center justify-between mb-2">
            <span className="t-caption uppercase tracking-wider text-ink-subdued">Latest notifications</span>
            <Link href="/notifications" onClick={() => setOpen(false)} className="t-caption a-lime">More →</Link>
          </div>
          {items.length === 0 ? (
            <p className="t-caption py-3">No notifications yet.</p>
          ) : (
            <div className="flex flex-col max-h-[380px] overflow-y-auto">
              {items.map((n: any) => (
                <button
                  key={n.id}
                  onClick={() => openItem(n)}
                  title={n.channel_id ? "open channel" : "mark as read"}
                  className={`text-left px-2 py-2 rounded-lg hover:bg-canvas-deep w-full ${n.status === "unread" ? "bg-canvas-deep/60" : "opacity-60"}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span role="img" aria-label={`${levelLabel(n.level)} notification`} className={`w-1.5 h-1.5 rounded-full shrink-0 ${levelDotClass(n.level)}`} />
                    <span className="t-caption text-white truncate flex-1">{n.title}</span>
                    {n.channel_name && <span className="chip chip-lime shrink-0">{n.channel_name}</span>}
                    <span className="t-caption ml-auto shrink-0">{timeAgo(n.created_at)}</span>
                  </div>
                  <p className="t-caption text-ink-subdued truncate mt-0.5">{n.message}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── User block: settings entry lives here, after audit log ─────────── */

function UserBlock({ collapsed, onLogout }: { collapsed: boolean; onLogout: () => void }) {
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

  if (collapsed) {
    return (
      <div className="border-t border-hairline p-3 shrink-0 grid place-items-center">
        <button
          onClick={onLogout}
          title="Log out"
          className="w-10 h-10 grid place-items-center rounded-full bg-hairline text-xs text-white"
        >
          {(name || "?").slice(0, 1).toUpperCase()}
        </button>
      </div>
    );
  }

  return (
    <div ref={ref} className="relative border-t border-hairline p-3 shrink-0">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-canvas-deep">
        <span className="w-8 h-8 rounded-full bg-hairline grid place-items-center text-xs text-white shrink-0">
          {(name || "?").slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 text-left flex-1">
          <span className="t-body-md text-white block truncate">{name}</span>
          <span className="t-caption text-ink-subdued">{me?.user?.role}</span>
        </span>
        <span className="ml-auto t-caption text-ink-subdued">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="absolute bottom-full left-3 right-3 mb-2 card p-2 shadow-2xl bg-canvas-raised border border-hairline rounded-xl">
          <div className="px-3 py-2">
            <div className="t-body-md text-white truncate">{email}</div>
            <div className="t-caption">role: {me?.user?.role}</div>
          </div>
          <div className="h-px bg-hairline my-1" />
          {USER_MENU.map(([href, label]) => (
            <Link key={href} href={href} onClick={() => setOpen(false)} className="block px-3 py-2 rounded-lg hover:bg-canvas-deep t-body-md text-on-canvas-subdued">{label}</Link>
          ))}
          <div className="h-px bg-hairline my-1" />
          <button onClick={onLogout} className="w-full text-left px-3 py-2 rounded-lg hover:bg-canvas-deep t-body-md text-on-canvas-subdued">Log out</button>
        </div>
      )}
    </div>
  );
}
