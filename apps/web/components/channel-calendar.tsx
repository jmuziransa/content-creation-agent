"use client";

import { useApi, fmtDateTime } from "@/lib/api";

// Calendar & ideas (plan §12.2): scheduled publish targets across the
// next 7 days + publish windows per format.
export function CalendarBody({ channelId, channel }: { channelId: string; channel: any }) {
  const { data } = useApi<any>(`/api/channels/${channelId}/calendar`);
  const scheduled = data?.scheduled || [];
  const windows: Record<string, string[]> = data?.windows || {};

  // next 7 days grid
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + i);
    return d;
  });

  return (
    <div className="flex flex-col gap-8">
      <div className="card p-6">
        <h2 className="t-body-lg">Next 7 days</h2>
        <div className="grid grid-cols-7 gap-2 mt-5">
          {days.map((d, i) => {
            const iso = d.toISOString().slice(0, 10);
            const items = scheduled.filter((s: any) => (s.scheduled_for || "").slice(0, 10) === iso);
            const isToday = i === 0;
            return (
              <div key={iso} className={`tile p-3 min-h-24 ${isToday ? "border-[#ccff00]" : ""}`}>
                <div className="t-caption">{d.toLocaleDateString(undefined, { weekday: "short" })} {d.getDate()}</div>
                <div className="mt-2 flex flex-col gap-1.5">
                  {items.map((s: any) => (
                    <div key={s.id} className="chip chip-lime truncate">
                      {s.platform} · {(s.scheduled_for || "").slice(11, 16)}
                    </div>
                  ))}
                  {i > 0 && !items.length && (windows.short || []).map((w: string) => (
                    <span key={w} className="mono text-[11px] text-[#57534a]">{w} window</span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {!scheduled.length && <p className="t-caption mt-4">Nothing scheduled yet — approved productions create publish targets in their format windows.</p>}
      </div>

      <div className="card p-6">
        <h2 className="t-body-lg">Publish windows</h2>
        <div className="flex gap-3 mt-4 flex-wrap">
          {Object.entries(windows).map(([format, ws]: any) => (
            <div key={format} className="tile p-4">
              <span className="chip">{format}</span>
              <div className="flex gap-2 mt-2">
                {(ws || []).map((w: string) => <span key={w} className="mono text-[13px] text-[#ccff00]">{w}</span>)}
              </div>
            </div>
          ))}
        </div>
        <p className="t-caption mt-4">Scheduler computes the next slot per window in the channel timezone; buffer and per-week caps apply.</p>
      </div>

      {scheduled.length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">Scheduled</h2>
          <table className="tbl mt-3">
            <thead><tr><th>Video</th><th>Platform</th><th>Status</th><th>When</th><th>Link</th></tr></thead>
            <tbody>
              {scheduled.map((s: any) => (
                <tr key={s.id}>
                  <td className="text-white">{s.title}</td>
                  <td><span className="chip">{s.platform}</span></td>
                  <td><span className={`chip ${s.status === "scheduled" ? "chip-warn" : ""}`}>{s.status}</span></td>
                  <td className="mono text-[#8a8781]">{fmtDateTime(s.scheduled_for)}</td>
                  <td>{s.external_url ? <a className="a-lime" href={s.external_url} target="_blank" rel="noreferrer">open</a> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
