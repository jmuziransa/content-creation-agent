"use client";

import { useState } from "react";
import { useApi, fmt, fmtWatchTime, fmtDuration } from "@/lib/api";

// Channel analytics (plan §12.2): range selector, daily trend area chart,
// platform split with share, top videos, engagement rate. Missing data
// shows as unavailable, never as zero.

const RANGES = [
  { label: "7d", days: 7 },
  { label: "30d", days: 30 },
  { label: "90d", days: 90 }
] as const;

export function AnalyticsBody({ channelId }: { channelId: string }) {
  const [range, setRange] = useState<number>(30);
  const from = new Date(Date.now() - range * 86400_000).toISOString().slice(0, 10);
  const { data, loading } = useApi<any>(`/api/channels/${channelId}/analytics?from=${from}`);
  const t = data?.totals || {};
  const byPlatform = data?.byPlatform || [];
  const byVideo = data?.byVideo || [];
  const daily = data?.daily || [];
  const topProduction = data?.topProduction || [];
  const hasData = byPlatform.length > 0 || (t.views || 0) > 0;
  const engagement = t.views ? Math.round(((t.likes || 0) + (t.comments || 0)) / t.views * 1000) / 10 : null;

  return (
    <div className="flex flex-col gap-8">
      {/* header + range */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="t-heading-md">Analytics</h2>
        <div className="flex gap-1">
          {RANGES.map(r => (
            <button key={r.days} onClick={() => setRange(r.days)}
              className={`t-caption px-3 py-1.5 rounded-full border ${range === r.days ? "border-[#ccff00] text-[#ccff00]" : "border-[#35322d] text-[#8a8781] hover:text-[#d9d9d9]"}`}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Kpi label={`Views · ${range}d`} value={hasData ? fmt(t.views) : "—"} />
        <Kpi label="Watch time" value={hasData ? fmtWatchTime(t.watch_time) : "—"} />
        <Kpi label="Likes" value={hasData ? fmt(t.likes) : "—"} />
        <Kpi label="Estimated revenue" value={t.revenue ? `$${fmt(t.revenue)}` : "—"} note="estimate until platform sync" />
        <Kpi label="Engagement rate" value={engagement !== null ? `${engagement}%` : "—"} note="(likes + comments) / views" />
      </div>

      {!hasData && !loading && (
        <div className="card p-8">
          <p className="t-body-lg text-[#d9d9d9]">No platform data yet.</p>
          <p className="t-caption mt-1">
            Analytics land here after the first publish to a connected account. Studio plays from
            this console already count. Data shows as unavailable — never as zero.
          </p>
        </div>
      )}

      {hasData && (
        <>
          {/* daily trend — area chart */}
          <div className="card p-6">
            <div className="flex items-center justify-between">
              <h2 className="t-body-lg">Daily views · {range} days</h2>
              <span className="t-caption">{fmt(daily.reduce((a: number, d: any) => a + (d.views || 0), 0))} total</span>
            </div>
            <TrendChart daily={daily} />
          </div>

          {/* per-platform with share */}
          <div className="card p-6">
            <h2 className="t-body-lg">By platform</h2>
            {byPlatform.length === 0 ? (
              <p className="t-caption mt-3">No platform breakdown yet.</p>
            ) : (
              <div className="mt-5 flex flex-col gap-4">
                {byPlatform.map((p: any) => {
                  const share = t.views ? Math.round(p.views / t.views * 100) : 0;
                  return (
                    <div key={p.platform}>
                      <div className="flex justify-between t-body-md">
                        <span className="capitalize text-[#d9d9d9]">{p.platform} <span className="t-caption text-[#8a8781]">· {share}%</span></span>
                        <span className="mono">{fmt(p.views)} views · {fmtWatchTime(p.watch_time)}</span>
                      </div>
                      <div className="h-1.5 mt-1.5 rounded bg-[#35322d] overflow-hidden">
                        <div className="h-full bg-[#ccff00]" style={{ width: `${share}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* per-video */}
          {byVideo.length > 0 && (
            <div className="card p-6">
              <h2 className="t-body-lg">Top videos</h2>
              <div className="overflow-x-auto">
                <table className="tbl mt-3">
                  <thead><tr><th>Video</th><th>Views</th><th>Likes</th><th>Comments</th></tr></thead>
                  <tbody>
                    {byVideo.map((v: any) => (
                      <tr key={v.external_video_id}>
                        <td className="text-white">{v.title || v.external_video_id}</td>
                        <td className="mono">{fmt(v.views)}</td>
                        <td className="mono">{fmt(v.likes)}</td>
                        <td className="mono">{fmt(v.comments)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* latest productions regardless */}
      {topProduction.length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">Latest productions</h2>
          <div className="overflow-x-auto">
            <table className="tbl mt-3">
              <thead><tr><th>Title</th><th>Status</th><th>Format</th><th>Duration</th></tr></thead>
              <tbody>
                {topProduction.map((p: any) => (
                  <tr key={p.id}>
                    <td className="text-white">{p.title}</td>
                    <td><span className="chip">{p.status}</span></td>
                    <td><span className="chip">{p.format}</span></td>
                    <td className="mono">{fmtDuration(Number(p.duration_seconds) || 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── SVG area chart with grid lines ─────────────────────────────────── */

function TrendChart({ daily }: { daily: any[] }) {
  if (!daily.length) return <p className="t-caption mt-4">No daily rows in this range.</p>;
  const W = 720, H = 200, PAD = 8;
  const max = Math.max(...daily.map(d => d.views), 1);
  const step = daily.length > 1 ? (W - PAD * 2) / (daily.length - 1) : 0;
  const pts = daily.map((d, i) => [PAD + i * step, H - PAD - (d.views / max) * (H - PAD * 2)]);
  const line = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${H - PAD} L${pts[0][0].toFixed(1)},${H - PAD} Z`;

  return (
    <div className="mt-5">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44" preserveAspectRatio="none">
        {/* grid */}
        {[0.25, 0.5, 0.75].map(f => (
          <line key={f} x1={PAD} x2={W - PAD} y1={PAD + f * (H - PAD * 2)} y2={PAD + f * (H - PAD * 2)} stroke="#35322d" strokeWidth="1" strokeDasharray="3 5" />
        ))}
        <path d={area} fill="#ccff00" opacity="0.12" />
        <path d={line} fill="none" stroke="#ccff00" strokeWidth="2" />
        {pts.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="2.5" fill="#ccff00">
            <title>{`${daily[i].date}: ${fmt(daily[i].views)} views`}</title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between t-caption mt-2">
        <span>{daily[0]?.date}</span>
        <span className="mono">peak {fmt(max)} / day</span>
        <span>{daily[daily.length - 1]?.date}</span>
      </div>
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card p-5">
      <div className="t-caption">{label}</div>
      <div className="t-heading-lg mt-1">{value}</div>
      {note && <div className="t-caption text-[#8a8781] mt-1">{note}</div>}
    </div>
  );
}
