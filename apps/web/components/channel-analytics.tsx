"use client";

import { useApi, fmt, fmtDuration } from "@/lib/api";

// Channel analytics (plan §12.2): normalized per-platform tabs, per-video
// table, daily trend. Missing data shows as unavailable, never as zero.
export function AnalyticsBody({ channelId }: { channelId: string }) {
  const { data, loading } = useApi<any>(`/api/channels/${channelId}/analytics`);
  const t = data?.totals || {};
  const byPlatform = data?.byPlatform || [];
  const byVideo = data?.byVideo || [];
  const daily = data?.daily || [];
  const topProduction = data?.topProduction || [];
  const hasData = byPlatform.length > 0;
  const maxDaily = Math.max(...daily.map((d: any) => d.views), 1);

  return (
    <div className="flex flex-col gap-8">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Views · 30d" value={hasData ? fmt(t.views) : "—"} />
        <Kpi label="Watch time" value={hasData ? `${fmt(Math.round((t.watch_time || 0) / 3600))}h` : "—"} />
        <Kpi label="Likes" value={hasData ? fmt(t.likes) : "—"} />
        <Kpi label="Revenue" value={t.revenue ? `$${fmt(t.revenue)}` : "—"} />
      </div>

      {!hasData && !loading && (
        <div className="card p-8">
          <p className="t-body-lg text-[#d9d9d9]">No platform data yet.</p>
          <p className="t-caption mt-1">
            Analytics land here after the first publish to a connected account. Until then,
            data shows as unavailable — never as zero.
          </p>
        </div>
      )}

      {hasData && (
        <>
          {/* daily trend */}
          <div className="card p-6">
            <h2 className="t-body-lg">Daily views · 30 days</h2>
            <div className="flex items-end gap-1 mt-6 h-40">
              {daily.map((d: any) => (
                <div key={d.date} className="flex-1 group relative" title={`${d.date}: ${fmt(d.views)} views`}>
                  <div className="w-full bg-[#ccff00] rounded-t" style={{ height: `${Math.max(2, (d.views / maxDaily) * 100)}%` }} />
                </div>
              ))}
            </div>
            <div className="flex justify-between t-caption mt-2">
              <span>{daily[0]?.date}</span>
              <span>{daily[daily.length - 1]?.date}</span>
            </div>
          </div>

          {/* per-platform */}
          <div className="card p-6">
            <h2 className="t-body-lg">By platform</h2>
            <table className="tbl mt-3">
              <thead><tr><th>Platform</th><th>Views</th><th>Watch time</th><th>Revenue</th></tr></thead>
              <tbody>
                {byPlatform.map((p: any) => (
                  <tr key={p.platform}>
                    <td className="capitalize text-white">{p.platform}</td>
                    <td className="mono">{fmt(p.views)}</td>
                    <td className="mono">{fmt(Math.round(p.watch_time / 3600))}h</td>
                    <td className="mono">{p.revenue ? `$${fmt(p.revenue)}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* per-video */}
          {byVideo.length > 0 && (
            <div className="card p-6">
              <h2 className="t-body-lg">Top videos</h2>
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
          )}
        </>
      )}

      {/* latest productions regardless */}
      {topProduction.length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">Latest productions</h2>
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
      )}
    </div>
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
