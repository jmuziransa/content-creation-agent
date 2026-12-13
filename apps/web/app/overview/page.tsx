"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApi, usePollSubscription, fmt, fmtWatchTime, timeAgo, onNotificationsChanged } from "@/lib/api";
import { levelLabel } from "@/lib/levels";
import { AuthGate } from "@/components/auth-gate";
import { CHANNEL_TABS } from "@/components/channel-shell";
import { Skeleton, Empty } from "@/components/states";

// Global overview (plan §12.1): KPIs → views by platform / channel →
// review queue + activity → channels (last). Data auto-syncs every few
// minutes and on window focus, so adding a channel shows up on its own.

function Overview() {
  const analyticsQ = useApi<any>("/api/analytics/global");
  const channelsQ = useApi<any>("/api/channels");
  const notifQ = useApi<any>("/api/notifications");

  const { data: analytics, loading: analyticsLoading, refresh: refreshAnalytics } = analyticsQ;
  const { data: channelsData, loading: channelsLoading, refresh: refreshChannels } = channelsQ;
  const { data: notif, refresh: refreshNotif } = notifQ;

  const channels = channelsData?.channels || [];
  const t = analytics?.totals || {};
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);

  // auto-sync: every 3 minutes + when the tab regains focus. The interval
  // goes through the shared poller (audit WE-02) so the three panels never
  // run three clocks; the focus listener is the actual freshness mechanism
  // for a user coming back to the tab.
  function syncAll() {
    refreshAnalytics();
    refreshChannels();
    refreshNotif();
    setSyncedAt(new Date());
  }
  useEffect(() => {
    window.addEventListener("focus", syncAll);
    return () => window.removeEventListener("focus", syncAll);
  }, [refreshAnalytics, refreshChannels, refreshNotif]); // eslint-disable-line react-hooks/exhaustive-deps
  usePollSubscription("/api/analytics/global", 180_000, syncAll);

  // notification read somewhere else (bell, inbox) → refresh the copy here
  // too, so the "N new" count and the activity list stay honest
  useEffect(() => onNotificationsChanged(refreshNotif), [refreshNotif]);

  const reviewQueue = analytics?.reviewQueue || [];
  const notifications = (notif?.notifications || []).filter((n: any) => n.type !== "review_required").slice(0, 4);
  const unread = (notif?.notifications || []).filter((n: any) => n.status === "unread").length;

  return (
    <main className="max-w-7xl mx-auto px-6 py-10">
      {/* header + THE single lime CTA in this band */}
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <h1 className="t-heading-lg">Global overview</h1>
          <p className="t-body-md text-ink-subdued mt-1">
            {channels.length} channel{channels.length === 1 ? "" : "s"} · last 30 days · auto-syncs every few minutes
            {syncedAt && <span className="mono"> (synced {syncedAt.toLocaleTimeString()})</span>}
          </p>
        </div>
        <Link href="/channels/new" className="btn-primary">+ Add channel</Link>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mt-8">
        <Kpi label="Views · 30d" value={fmt(t.views)} />
        {/* QA round 2: extreme watch-time reads like a bug at first glance —
            tag the seeded demo numbers instead of explaining them away */}
        <Kpi label="Watch time" value={fmtWatchTime(t.watch_time)}
          demo={Number(t.watch_time || 0) > 720 * 3600} />
        <Kpi label="Likes" value={fmt(t.likes)} />
        <Kpi label="Estimated revenue" value={t.revenue ? `$${fmt(t.revenue)}` : "—"} note="estimate — sync refines it" />
        <Kpi label="Platforms live" value={String(analytics?.platformsLive ?? 0)} note={platformsLiveNote(analytics)} />
      </div>

      {/* views by platform + channel — right after the overview numbers */}
      <div className="grid lg:grid-cols-2 gap-5 mt-8">
        <div className="card p-6">
          <h3 className="t-body-lg">Views by platform</h3>
          <PlatformRows byPlatform={analytics?.byPlatform || []} loading={analyticsLoading} />
        </div>
        <div className="card p-6">
          <h3 className="t-body-lg">Views by channel</h3>
          <ChannelRows byChannel={analytics?.byChannel || []} loading={analyticsLoading} />
        </div>
      </div>

      {/* review queue + activity — each in its own section */}
      <div className="grid lg:grid-cols-2 gap-5 mt-8">
        <section className="card p-6">
          <div className="flex items-center justify-between">
            <h3 className="t-body-lg">Needs your review</h3>
            {reviewQueue.length > 0 && <span className="chip chip-warn">{reviewQueue.length} waiting</span>}
          </div>
          {reviewQueue.length === 0 ? (
            <p className="t-caption mt-4">Nothing waiting. Approvals land here with facts, rights and disclosure checks.</p>
          ) : (
            <div className="flex flex-col gap-3 mt-4">
              {reviewQueue.slice(0, 5).map((p: any) => (
                <Link key={p.id} href={`/channels/${p.channel_id}/pipeline?production=${p.id}`} className="flex items-center gap-3 tile p-3 hover:border-hairline-warm">
                  {p.thumbnail_url
                    ? <img src={p.thumbnail_url} alt="" className="w-20 h-11 object-cover rounded shrink-0" />
                    : <span className="w-20 h-11 rounded bg-canvas-deep shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <div className="t-body-md text-white truncate" title={p.title}>{p.title}</div>
                    <div className="t-caption truncate" title={`${p.channel_name} · ${timeAgo(p.created_at)}`}>{p.channel_name} · {timeAgo(p.created_at)}</div>
                  </div>
                  <span className="chip chip-warn shrink-0">review</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="card p-6">
          <div className="flex items-center justify-between">
            <h3 className="t-body-lg">Notifications</h3>
            <Link href="/notifications" className="t-caption a-lime">{unread > 0 ? `${unread} new · all →` : "all →"}</Link>
          </div>
          {notifications.length === 0 ? (
            <Empty title="Quiet for now" hint="Publishes, review requests and provider health land here." />
          ) : (
            <div className="flex flex-col gap-2 mt-4">
              {notifications.map((n: any) => (
                <Link key={n.id} href="/notifications" className="flex items-start gap-3 tile p-3 hover:border-hairline-warm">
                  {/* audit WE-06: the level used to be a colour and nothing
                      else — a screen-reader user could not tell an error from
                      an informational item. */}
                  <span
                    role="img"
                    aria-label={`${levelLabel(n.level)} notification`}
                    className={`w-1.5 h-1.5 rounded-full mt-2 shrink-0 ${n.level === "error" ? "bg-error" : n.level === "warn" ? "bg-warn" : n.level === "success" ? "bg-ok" : "bg-hairline-warm"}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="t-body-md text-white truncate" title={n.title}>{n.title}</div>
                    <div className="t-caption truncate" title={n.message}>{n.message}</div>
                  </div>
                  <span className="t-caption shrink-0">{timeAgo(n.created_at)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* channels — last */}
      <div className="flex items-center justify-between mt-12 mb-5">
        <h2 className="t-heading-md">Channels</h2>
        <span className="t-caption">{channels.filter((c: any) => c.status === "active").length} active</span>
      </div>
      {channelsLoading ? (
        <Skeleton rows={3} />
      ) : channels.length === 0 ? (
        <div className="card p-10 text-center">
          <Empty title="No channels yet" hint="Create your first channel to start producing." action={<Link href="/channels/new" className="btn-primary">New channel</Link>} />
          <p className="t-caption mt-1">Spin up your first mode-locked channel in the wizard.</p>
          <Link href="/channels/new" className="btn-primary mt-6">+ Add channel</Link>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
          {channels.map((c: any) => <ChannelCard key={c.id} c={c} />)}
          {/* QA round 2: with only a channel or two the grid ends abruptly —
              a dashed CTA tile keeps "+ Add channel" one click away */}
          {channels.length < 3 && (
            <Link href="/channels/new"
              className="card p-6 border-dashed border-hairline-warm hover:border-primary grid place-items-center min-h-[150px] group">
              <div className="text-center">
                <div className="t-heading-lg text-primary group-hover:scale-110 transition-transform">+</div>
                <div className="t-body-md text-on-canvas-subdued mt-1">Add channel</div>
                <div className="t-caption text-ink-subdued mt-1">pick a mode, lock formats, connect platforms</div>
              </div>
            </Link>
          )}
        </div>
      )}
    </main>
  );
}

function platformsLiveNote(analytics: any): string {
  const platforms = (analytics?.platformsConnected || []) as string[];
  // QA v4: kept short enough to fit one line on a 5-up KPI card — the wrap
  // worked, but a mid-phrase break still read as truncation at a glance
  return platforms.length ? `connected: ${platforms.join(", ")}` : "connect platforms in settings";
}

function Kpi({ label, value, note, demo }: { label: string; value: string; note?: string; demo?: boolean }) {
  return (
    <div className="card p-5">
      <div className="t-caption">{label}</div>
      <div className="t-heading-lg mt-1 flex items-center gap-2 flex-wrap">
        {value}
        {demo && (
          <span className="chip !text-[10px]" title="seeded demo figures — connect real platform accounts in channel settings to replace them">
            demo data
          </span>
        )}
      </div>
      {note && <div className="t-caption text-ink-subdued mt-1" title={note}>{note}</div>}
    </div>
  );
}

/* ── channel card with the ⚙️ quick-menu ─────────────────────────────── */

function ChannelCard({ c }: { c: any }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const statusChip =
    c.status === "active" ? "chip-ok" :
    c.status === "paused" ? "chip-warn" :
    c.status === "draft" ? "" : "chip-error";

  const contentType = (formats: any[]) => {
    const fs = (formats || []).map(f => f.format);
    if (fs.includes("short") && fs.includes("long")) return "shorts + long";
    if (fs.includes("short")) return "shorts";
    if (fs.includes("long")) return "long-form";
    return "";
  };

  return (
    <div className="card p-6 block hover:border-hairline-warm relative">
      <div className="flex items-start justify-between gap-3">
        <Link href={`/channels/${c.id}/overview`} className="min-w-0 flex-1">
          <h3 className="t-heading-md text-white truncate">{c.name}</h3>
          <p className="t-caption mt-1 truncate">{c.description || c.slug}</p>
        </Link>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`chip ${statusChip}`}>{c.status}</span>
          {/* quick settings dropdown */}
          <div className="relative">
            <button aria-label={`${c.name} options`} onClick={() => setMenuOpen(o => !o)} className="w-8 h-8 grid place-items-center rounded-lg hover:bg-canvas-deep text-ink-subdued hover:text-white">
              ⚙
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 top-9 z-20 w-44 card p-1.5 shadow-xl bg-canvas-raised">
                  {CHANNEL_TABS.map(([slug, label]) => (
                    <Link key={slug} href={`/channels/${c.id}/${slug}`} onClick={() => setMenuOpen(false)}
                      className="block px-3 py-2 rounded-lg hover:bg-canvas-deep t-body-md text-on-canvas-subdued">
                      {label}
                    </Link>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <Link href={`/channels/${c.id}/overview`}>
        <div className="flex flex-wrap gap-2 mt-4">
          <span className="chip chip-lime">{(c.mode_id || "").replace(/_/g, " ")}</span>
          {contentType(c.formats) && <span className="chip">{contentType(c.formats)}</span>}
        </div>
      </Link>
    </div>
  );
}

/* ── platform / channel bars ─────────────────────────────────────────── */

function PlatformRows({ byPlatform, loading }: { byPlatform: any[]; loading: boolean }) {
  if (loading) return <Skeleton rows={2} />;
  if (!byPlatform.length) return <p className="t-caption mt-4">No platform data yet — connect an account and publish.</p>;
  const max = Math.max(...byPlatform.map(p => p.views), 1);
  return (
    <div className="mt-4 flex flex-col gap-3">
      {byPlatform.map(p => (
        <div key={p.platform}>
          <div className="flex justify-between t-body-md">
            <span className="capitalize text-on-canvas-subdued">{p.platform}</span>
            <span className="mono">{fmt(p.views)} views</span>
          </div>
          <div className="h-1.5 mt-1.5 rounded bg-hairline overflow-hidden">
            <div className="h-full bg-primary" style={{ width: `${(p.views / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function ChannelRows({ byChannel, loading }: { byChannel: any[]; loading: boolean }) {
  if (loading) return <Skeleton rows={2} />;
  if (!byChannel.length) return <p className="t-caption mt-4">No analytics yet — generate and publish first.</p>;
  const max = Math.max(...byChannel.map(p => p.views), 1);
  return (
    <div className="mt-4 flex flex-col gap-3">
      {byChannel.map(p => (
        <div key={p.channel_id}>
          <div className="flex justify-between t-body-md">
            <span className="text-on-canvas-subdued">{p.channel_name}</span>
            <span className="mono">{fmt(p.views)} views</span>
          </div>
          <div className="h-1.5 mt-1.5 rounded bg-hairline overflow-hidden">
            <div className="h-full bg-primary" style={{ width: `${(p.views / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function OverviewPage() {
  return <AuthGate><Overview /></AuthGate>;
}
