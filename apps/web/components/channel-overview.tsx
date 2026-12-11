"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useApi, fmt, fmtWatchTime, fmtDuration, timeAgo } from "@/lib/api";
import { ModeStudio } from "@/components/mode-views";

// Channel overview: live KPIs (auto-syncing), the MODE STUDIO band (each of
// the 8 engines renders its own accent, KPIs and panels — user call), pipeline
// status, next publishes, recent productions (plan §12.2).
export function ChannelOverviewBody({ channelId, channel }: { channelId: string; channel: any }) {
  const analyticsQ = useApi<any>(`/api/channels/${channelId}/analytics`);
  const productionsQ = useApi<any>(`/api/channels/${channelId}/productions`);
  const jobsQ = useApi<any>(`/api/channels/${channelId}/jobs`);
  const calendarQ = useApi<any>(`/api/channels/${channelId}/calendar`);

  const { data: analytics, refresh: refreshAnalytics } = analyticsQ;
  const { data: productions, refresh: refreshProductions } = productionsQ;
  const { data: jobs, refresh: refreshJobs } = jobsQ;
  const { data: calendar } = calendarQ;

  // live data: refresh every minute while the tab is open. The deps are the
  // stable useCallback refreshers — useApi returns a fresh object literal
  // every render, so depending on the objects themselves tore the interval
  // down and re-created it (resetting the clock) on every render, silently
  // stretching the period whenever anything else re-rendered the page.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden) return;
      refreshAnalytics();
      refreshProductions();
      refreshJobs();
    }, 60_000);
    return () => clearInterval(t);
  }, [refreshAnalytics, refreshProductions, refreshJobs]);

  const t = analytics?.totals || {};
  const needsReview = (productions?.productions || []).filter((p: any) => ["needs_review", "needs_attention"].includes(p.status));
  const running = (jobs?.jobs || []).filter((j: any) => j.status === "running" || j.status === "queued");
  const recent = (productions?.productions || []).slice(0, 6);

  return (
    <div>
      {/* KPI row — live from the metrics table */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Kpi label="Views · 30d" value={fmt(t.views)} />
        <Kpi label="Watch time" value={fmtWatchTime(t.watch_time)} />
        <Kpi label="Likes" value={fmt(t.likes)} />
        <Kpi label="Cost mode" value={channel.cost_mode || "standard"} />
        <Kpi label="Awaiting review" value={String(needsReview.length)} highlight={needsReview.length > 0} />
      </div>

      {/* the mode studio — every engine renders its own band here */}
      <ModeStudio channel={channel} />

      <div className="grid lg:grid-cols-2 gap-5 mt-8">
        {/* pipeline status */}
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <h3 className="t-body-lg">Pipeline</h3>
            <Link href={`/channels/${channelId}/pipeline`} className="btn-ghost">Open pipeline →</Link>
          </div>
          {running.length > 0 ? (
            <div className="mt-4 flex flex-col gap-3">
              {running.slice(0, 3).map((j: any) => (
                <div key={j.id}>
                  <div className="flex justify-between t-body-md">
                    <span className="text-[#d9d9d9] truncate max-w-[70%]">{j.topic || "generation"}</span>
                    <span className="mono text-[#ccff00]">{j.stage} · {j.progress}%</span>
                  </div>
                  <div className="h-1.5 mt-1.5 rounded bg-[#35322d] overflow-hidden">
                    <div className="h-full bg-[#ccff00] transition-all" style={{ width: `${j.progress}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="t-caption mt-3">No jobs running. Generate from the Pipeline view.</p>
          )}
          {needsReview.length > 0 && (
            <p className="t-body-md text-[#e8b35a] mt-4">
              ● {needsReview.length} production{needsReview.length === 1 ? "" : "s"} awaiting your review.
            </p>
          )}
        </div>

        {/* next publishes */}
        <div className="card p-6">
          <div className="flex items-center justify-between">
            <h3 className="t-body-lg">Next publishes</h3>
            <Link href={`/channels/${channelId}/calendar`} className="btn-ghost">Calendar →</Link>
          </div>
          {(calendar?.scheduled || []).length ? (
            <table className="tbl mt-3">
              <tbody>
                {calendar.scheduled.slice(0, 5).map((s: any) => (
                  <tr key={s.id}>
                    <td className="text-white">{s.title?.slice(0, 34)}</td>
                    <td><span className="chip">{s.platform}</span></td>
                    <td className="mono text-[#8a8781]">{s.scheduled_for ? timeAgo(s.scheduled_for) : "queued"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="t-caption mt-3">Nothing scheduled yet — approve a production to create publish targets.</p>
          )}
        </div>
      </div>

      {/* recent productions */}
      <h2 className="t-heading-md mt-10 mb-4">Recent productions</h2>
      {recent.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="t-body-md text-[#d9d9d9]">No productions yet.</p>
          <Link href={`/channels/${channelId}/pipeline`} className="btn-primary mt-5">Generate the first video</Link>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
          {recent.map((p: any) => {
            const vertical = p.format === "short" || p.aspect_ratio === "9:16";
            return (
            <Link key={p.id} href={`/channels/${channelId}/pipeline?production=${p.id}`} className="card overflow-hidden block hover:border-[#4d4a46]">
              <div className={`${vertical ? "aspect-[9/16]" : "aspect-video"} bg-[#1c180d] relative`}>
                {p.thumbnail_url ? (
                  <img src={p.thumbnail_url} alt={p.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full grid place-items-center t-caption">no thumbnail</div>
                )}
                <span className={`chip absolute top-3 left-3 ${p.status === "needs_review" ? "chip-warn" : p.status === "published" ? "chip-ok" : p.status === "needs_attention" ? "chip-error" : ""}`}>
                  {p.status.replace(/_/g, " ")}
                </span>
              </div>
              <div className="p-4">
                <div className="t-body-md text-white truncate">{p.title || "untitled"}</div>
                <div className="t-caption mt-1">
                  {p.format} · {fmtDuration(Number(p.duration_seconds) || 0)} · {timeAgo(p.created_at)}
                  {p.simulated ? " · simulated (blocked from publish)" : ""}
                </div>
              </div>
            </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`card p-5 ${highlight ? "border-[#e8b35a]" : ""}`}>
      <div className="t-caption">{label}</div>
      <div className="t-heading-lg mt-1">{value}</div>
    </div>
  );
}
