"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api, useApi } from "@/lib/api";

// Global shell header: logo · channel switcher · global search · 🔔 · user
// (plan §12.1). One lime surface rule: the lime square logo + the single
// primary CTA in context — everything else stays hairline/neutral.

export interface ChannelSummary {
  id: string;
  name: string;
  slug: string;
  mode_id: string;
  status: string;
}

export function TopNav({ channelId, channels }: { channelId?: string; channels?: ChannelSummary[] }) {
  const router = useRouter();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const { data: me } = useApi<any>("/api/auth/me");
  const { data: notif } = useApi<any>("/api/notifications?unread=1", [], );
  const unread = notif?.unread ?? 0;

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  return (
    <header className="h-16 border-b border-[#35322d] bg-[#110e08] sticky top-0 z-40">
      <div className="max-w-7xl mx-auto h-full px-6 flex items-center gap-4">
        <Link href="/overview" className="flex items-center gap-2.5">
          <span className="grid place-items-center w-8 h-8 rounded-[10px] bg-[#ccff00] text-[#110e08] font-bold text-sm">C</span>
          <span className="hidden sm:block t-body-md text-white">Content Creation Agent</span>
        </Link>

        {channels && channels.length > 0 && (
          <ChannelSwitcher channelId={channelId} channels={channels} />
        )}

        <div className="flex-1" />

        <Link href="/notifications" className="relative w-10 h-10 grid place-items-center rounded-full hover:bg-[#1c180d]">
          <span className="text-lg">🔔</span>
          {unread > 0 && (
            <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ff6b5e] text-[#110e08] text-[10px] font-bold grid place-items-center">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Link>

        <div className="relative">
          <button
            onClick={() => setUserMenuOpen(o => !o)}
            className="flex items-center gap-2 h-10 px-3 rounded-full hover:bg-[#1c180d]"
          >
            <span className="w-7 h-7 rounded-full bg-[#35322d] grid place-items-center text-xs text-white">
              {(me?.user?.name || me?.user?.email || "?").slice(0, 1).toUpperCase()}
            </span>
            <span className="hidden md:block t-body-md text-[#d9d9d9]">{me?.user?.name || me?.user?.email}</span>
          </button>
          {userMenuOpen && (
            <div className="absolute right-0 mt-2 w-56 card p-2 shadow-xl">
              <div className="px-3 py-2">
                <div className="t-body-md text-white">{me?.user?.email}</div>
                <div className="t-caption">role: {me?.user?.role}</div>
              </div>
              <div className="h-px bg-[#35322d] my-1" />
              <Link href="/settings/providers" onClick={() => setUserMenuOpen(false)} className="block px-3 py-2 rounded-lg hover:bg-[#1c180d] t-body-md text-[#d9d9d9]">Providers</Link>
              <Link href="/settings/prompts" onClick={() => setUserMenuOpen(false)} className="block px-3 py-2 rounded-lg hover:bg-[#1c180d] t-body-md text-[#d9d9d9]">Prompt registry</Link>
              <Link href="/settings/webhooks" onClick={() => setUserMenuOpen(false)} className="block px-3 py-2 rounded-lg hover:bg-[#1c180d] t-body-md text-[#d9d9d9]">Webhooks</Link>
              <Link href="/settings/users" onClick={() => setUserMenuOpen(false)} className="block px-3 py-2 rounded-lg hover:bg-[#1c180d] t-body-md text-[#d9d9d9]">Users & access</Link>
              <Link href="/settings/audit" onClick={() => setUserMenuOpen(false)} className="block px-3 py-2 rounded-lg hover:bg-[#1c180d] t-body-md text-[#d9d9d9]">Audit log</Link>
              <div className="h-px bg-[#35322d] my-1" />
              <button onClick={logout} className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1c180d] t-body-md text-[#d9d9d9]">Log out</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function ChannelSwitcher({ channelId, channels }: { channelId?: string; channels: ChannelSummary[] }) {
  const [open, setOpen] = useState(false);
  const active = channels.find(c => c.id === channelId);
  const pathname = usePathname();

  function hrefFor(id: string) {
    if (pathname.startsWith("/channels/") && pathname.split("/").length > 2) {
      return `/channels/${id}/${pathname.split("/")[3] || "overview"}`;
    }
    return `/channels/${id}/overview`;
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 h-10 px-4 rounded-full border border-[#4d4a46] hover:border-[#d9d9d9] t-body-md text-[#d9d9d9]"
      >
        <span className="w-2 h-2 rounded-full bg-[#ccff00]" />
        {active ? active.name : "Channels"}
        <span className="text-[10px]">▼</span>
      </button>
      {open && (
        <div className="absolute left-0 mt-2 w-64 card p-2 shadow-xl z-50">
          {channels.map(c => (
            <Link
              key={c.id}
              href={hrefFor(c.id)}
              onClick={() => setOpen(false)}
              className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[#1c180d]"
            >
              <span className="t-body-md text-white">{c.name}</span>
              <span className="chip">{c.mode_id.replace(/_/g, " ")}</span>
            </Link>
          ))}
          <div className="h-px bg-[#35322d] my-1" />
          <Link href="/channels/new" onClick={() => setOpen(false)} className="block px-3 py-2 rounded-lg hover:bg-[#1c180d] t-body-md text-[#ccff00]">
            + Add channel
          </Link>
        </div>
      )}
    </div>
  );
}

export function ChannelTabs({ channelId }: { channelId: string }) {
  const pathname = usePathname();
  const tabs = [
    ["overview", "Overview"],
    ["pipeline", "Pipeline"],
    ["calendar", "Calendar"],
    ["analytics", "Analytics"],
    ["engagement", "Engagement"],
    ["readiness", "Readiness"],
    ["mode", "Mode & Engine"],
    ["guardrails", "Guardrails"],
    ["settings", "Settings"]
  ];
  return (
    <nav className="flex gap-1 overflow-x-auto border-b border-[#35322d] px-6">
      {tabs.map(([slug, label]) => {
        const href = `/channels/${channelId}/${slug}`;
        const active = pathname === href || pathname.startsWith(href + "/");
        return (
          <Link
            key={slug}
            href={href}
            className={`whitespace-nowrap px-4 py-3 t-body-md border-b-2 ${active ? "text-white border-[#ccff00]" : "text-[#8a8781] border-transparent hover:text-[#d9d9d9]"}`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
