"use client";

import Link from "next/link";
import { useApi, fmt, fmtDate } from "@/lib/api";
import { AuthGate } from "@/components/auth-gate";

function Overview() {
  const { data: analytics, loading: analyticsLoading } = useApi<any>("/api/analytics/global");
  const { data: channelsData, loading: channelsLoading } = useApi<any>("/api/channels");
  const { data: notif } = useApi<any>("/api/notifications");

  const channels = channelsData?.channels || [];
  const totals = analytics?.totals || {};
  const t = analytics?.totals || {};

  return (
    <main className="max-w-7xl mx-auto px-6 py-10">
      {/* header + THE single lime CTA in this band */}
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <h1 className="t-heading-lg">Global overview</h1>
          <p className="t-body-md text-[#8a8781] mt-1">
            {channels.length} channel{channels.length === 1 ? "" : "s"} · last 30 days
          </p>
        </div>
        <Link href="/channels/new" className="btn-primary">+ Add channel</Link>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mt-8">
        <Kpi label="Views · 30d" value={fmt(t.views)} />
        <Kpi label="Watch time" value={`${fmt(Math.round((t.watch_time || 0) / 3600))}h`} />
        <Kpi label="Likes" value={fmt(t.likes)} />
        <Kpi label="Revenue" value={t.revenue ? `$${fmt(t.revenue)}` : "—"} />
        <Kpi label="Platforms live" value={String((analytics?.byPlatform || []).length)} />
      </div>

      {/* alerts strip */}
      {(notif?.notifications || []).slice(0, 3).map((n: any) => (
        <Alert key={n.id} n={n} />
      ))}

      {/* channel cards */}
      <h2 className="t-heading-md mt-12 mb-5">Channels</h2>
      {channelsLoading ? (
        <p className="t-body-md text-[#8a8781]">Loading channels…</p>
      ) : channels.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="t-body-lg text-[#d9d9d9]">No channels yet.</p>
          <p className="t-caption mt-1">Spin up your first mode-locked channel in the 8-step wizard.</p>
          <Link href="/channels/new" className="btn-primary mt-6">+ Add channel</Link>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
          {channels.map((c: any) => <ChannelCard key={c.id} c={c} />)}
        </div>
      )}

      {/* per-platform + per-channel analytics */}
      <div className="grid lg:grid-cols-2 gap-5 mt-12">
        <div className="card p-6">
          <h3 className="t-body-lg">Views by platform</h3>
          <PlatformRows byPlatform={analytics?.byPlatform || []} loading={analyticsLoading} />
        </div>
        <div className="card p-6">
          <h3 className="t-body-lg">Views by channel</h3>
          <ChannelRows byChannel={analytics?.byChannel || []} loading={analyticsLoading} />
        </div>
      </div>
    </main>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-5">
      <div className="t-caption">{label}</div>
      <div className="t-heading-lg mt-1">{value}</div>
    </div>
  );
}

function Alert({ n }: { n: any }) {
  const level = n.level === "error" || n.level === "warn" ? "warn" : "info";
  return (
    <div className="mt-3 flex items-center gap-3 card p-4">
      <span className={`chip ${level === "warn" ? "chip-warn" : ""}`}>{n.type.replace(/_/g, " ")}</span>
      <div className="flex-1">
        <div className="t-body-md text-white">{n.title}</div>
        <div className="t-caption">{n.message}</div>
      </div>
      <span className="t-caption">{fmtDate(n.created_at)}</span>
    </div>
  );
}

function ChannelCard({ c }: { c: any }) {
  const statusChip =
    c.status === "active" ? "chip-ok" :
    c.status === "paused" ? "chip-warn" :
    c.status === "draft" ? "" : "chip-error";
  return (
    <Link href={`/channels/${c.id}/overview`} className="card p-6 block hover:border-[#4d4a46]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="t-heading-md text-white">{c.name}</h3>
          <p className="t-caption mt-1">{c.description || c.slug}</p>
        </div>
        <span className={`chip ${statusChip}`}>{c.status}</span>
      </div>
      <div className="flex flex-wrap gap-2 mt-4">
        <span className="chip chip-lime">{(c.mode_id || "").replace(/_/g, " ")}</span>
        {(c.platforms || []).map((p: string) => <span key={p} className="chip">{p}</span>)}
        {(c.formats || []).map((f: any) => (
          <span key={f.format} className="chip">{f.format} · {f.aspect_ratio}</span>
        ))}
      </div>
    </Link>
  );
}

function PlatformRows({ byPlatform, loading }: { byPlatform: any[]; loading: boolean }) {
  if (loading) return <p className="t-caption mt-4">loading…</p>;
  if (!byPlatform.length) return <p className="t-caption mt-4">No platform data yet — connect an account and publish.</p>;
  const max = Math.max(...byPlatform.map(p => p.views), 1);
  return (
    <div className="mt-4 flex flex-col gap-3">
      {byPlatform.map(p => (
        <div key={p.platform}>
          <div className="flex justify-between t-body-md">
            <span className="capitalize text-[#d9d9d9]">{p.platform}</span>
            <span className="mono">{fmt(p.views)} views</span>
          </div>
          <div className="h-1.5 mt-1.5 rounded bg-[#35322d] overflow-hidden">
            <div className="h-full bg-[#ccff00]" style={{ width: `${(p.views / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function ChannelRows({ byChannel, loading }: { byChannel: any[]; loading: boolean }) {
  if (loading) return <p className="t-caption mt-4">loading…</p>;
  if (!byChannel.length) return <p className="t-caption mt-4">No analytics yet — generate and publish first.</p>;
  const max = Math.max(...byChannel.map(p => p.views), 1);
  return (
    <div className="mt-4 flex flex-col gap-3">
      {byChannel.map(p => (
        <div key={p.channel_id}>
          <div className="flex justify-between t-body-md">
            <span className="text-[#d9d9d9]">{p.channel_name}</span>
            <span className="mono">{fmt(p.views)} views</span>
          </div>
          <div className="h-1.5 mt-1.5 rounded bg-[#35322d] overflow-hidden">
            <div className="h-full bg-[#ccff00]" style={{ width: `${(p.views / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function OverviewPage() {
  return <AuthGate><Overview /></AuthGate>;
}
