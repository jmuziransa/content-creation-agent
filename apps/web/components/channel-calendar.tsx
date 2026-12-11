"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useApi, fmtDateTime } from "@/lib/api";

// Calendar (plan §12.2, user spec): a real month grid. Three event kinds:
//   🟢 publish  — the upload goes out (publish targets)
//   🔵 creation — a video starts being created (generation jobs)
//   ⚪ planned  — topics waiting in the planning queue
// Below the grid: the full event list for the month + publish windows.

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const EVENT_STYLE: Record<string, { chip: string; dot: string; label: string }> = {
  publish: { chip: "chip-ok", dot: "bg-[#9bd94e]", label: "upload" },
  creation: { chip: "chip-warn", dot: "bg-[#e8b35a]", label: "creation" },
  planned: { chip: "", dot: "bg-[#4d4a46]", label: "planned" }
};

function isoDate(d: Date) { return d.toISOString().slice(0, 10); }

export function CalendarBody({ channelId }: { channelId: string }) {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  const monthKey = `${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}`;
  const { data } = useApi<any>(`/api/channels/${channelId}/calendar?month=${monthKey}`);

  const events = useMemo(() => {
    const evts = [
      ...((data?.events?.publishes || []).map((p: any) => ({ ...p, key: p.id }))),
      ...((data?.events?.creations || []).map((c: any) => ({ ...c, key: c.id }))),
      ...((data?.events?.planned || []).map((p: any) => ({ ...p, key: p.id })))
    ];
    const byDay = new Map<string, any[]>();
    for (const e of evts) {
      if (!e.scheduled_for) continue;
      const day = e.scheduled_for.slice(0, 10);
      const list = byDay.get(day) || [];
      list.push(e);
      byDay.set(day, list);
    }
    return { byDay, flat: evts.sort((a: any, b: any) => String(a.scheduled_for).localeCompare(String(b.scheduled_for))) };
  }, [data]);

  // month grid: Monday-first, 6 rows fixed
  const cells = useMemo(() => {
    const first = new Date(Date.UTC(cursor.y, cursor.m, 1));
    const startOffset = (first.getUTCDay() + 6) % 7; // Monday = 0
    const start = new Date(first);
    start.setUTCDate(start.getUTCDate() - startOffset);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setUTCDate(start.getUTCDate() + i);
      return d;
    });
  }, [cursor]);

  // "today" is the user's LOCAL calendar day, not the UTC one — at UTC-5
  // after 19:00 the old UTC key ringed tomorrow's cell; at UTC+8 before
  // 08:00 it ringed yesterday's. The grid holds every day of the month, so
  // the local key always matches a cell.
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const monthLabel = new Date(Date.UTC(cursor.y, cursor.m, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const windows: Record<string, string[]> = data?.windows || {};
  const inMonth = (d: Date) => d.getUTCMonth() === cursor.m && d.getUTCFullYear() === cursor.y;

  function shiftMonth(delta: number) {
    setCursor(c => {
      const d = new Date(Date.UTC(c.y, c.m + delta, 1));
      return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
    });
  }

  return (
    <div className="flex flex-col gap-8">
      {/* month grid */}
      <div className="card p-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <button className="btn-ghost" aria-label="Previous month" onClick={() => shiftMonth(-1)}>‹</button>
            <h2 className="t-body-lg capitalize min-w-[160px] text-center">{monthLabel}</h2>
            <button className="btn-ghost" aria-label="Next month" onClick={() => shiftMonth(1)}>›</button>
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            {[["publish", "upload"], ["creation", "creation"], ["planned", "planned"]].map(([k, label]) => (
              <span key={k} className="flex items-center gap-1.5 t-caption">
                <span className={`w-2 h-2 rounded-full ${EVENT_STYLE[k].dot}`} /> {label}
              </span>
            ))}
            <button className="btn-ghost" onClick={() => { const d = new Date(); setCursor({ y: d.getFullYear(), m: d.getMonth() }); }}>today</button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 mt-5">
          {WEEKDAYS.map(w => <div key={w} className="t-caption text-[#8a8781] text-center pb-1">{w}</div>)}
          {cells.map(d => {
            const key = isoDate(d);
            const dayEvents = events.byDay.get(key) || [];
            const isToday = key === todayIso;
            const dim = !inMonth(d);
            return (
              <div
                key={key}
                className={`tile p-1.5 min-h-[86px] flex flex-col ${isToday ? "border-[#ccff00]" : ""} ${dim ? "opacity-35" : ""}`}
              >
                <div className="flex items-center justify-between">
                  <span className={`t-caption ${isToday ? "text-[#ccff00]" : ""}`}>{d.getUTCDate()}</span>
                  {dayEvents.length > 0 && <span className="t-caption text-[#57534a]">{dayEvents.length}</span>}
                </div>
                <div className="mt-1 flex flex-col gap-1 overflow-hidden">
                  {dayEvents.slice(0, 3).map((e: any) => (
                    <span key={e.key} className={`chip ${EVENT_STYLE[e.type]?.chip} truncate`} title={`${EVENT_STYLE[e.type]?.label}: ${e.title || e.topic || ""} ${(e.scheduled_for || "").slice(11, 16)}`}>
                      {(e.platform ? `${e.platform} ` : "") + ((e.title || e.topic || "video").slice(0, 18))}
                    </span>
                  ))}
                  {dayEvents.length > 3 && <span className="t-caption text-[#57534a]">+{dayEvents.length - 3} more</span>}
                </div>
              </div>
            );
          })}
        </div>
        {events.flat.length === 0 && (
          <p className="t-caption mt-4">
            Nothing on this month — approve a production (upload events appear), queue topics (planning events) or let the scheduler start a generation (creation events).
          </p>
        )}
      </div>

      {/* month agenda */}
      {events.flat.length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">This month</h2>
          <table className="tbl mt-3">
            <thead><tr><th>When</th><th>Kind</th><th>Video</th><th>Platform</th><th>Status</th><th>Link</th></tr></thead>
            <tbody>
              {events.flat.map((e: any) => (
                <tr key={e.key}>
                  <td className="mono text-[#8a8781]">{fmtDateTime(e.scheduled_for)}</td>
                  <td><span className={`chip ${EVENT_STYLE[e.type]?.chip}`}>{EVENT_STYLE[e.type]?.label}</span></td>
                  <td className="text-white">{e.title || e.topic || "untitled"}</td>
                  <td>{e.platform ? <span className="chip">{e.platform}</span> : "—"}</td>
                  <td><span className="chip">{e.status || "queued"}</span></td>
                  <td>{e.external_url ? <a className="a-lime" href={e.external_url} target="_blank" rel="noreferrer">open</a> : <Link className="a-lime" href={`/channels/${channelId}/pipeline`}>pipeline →</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* publish windows */}
      <div className="card p-6">
        <h2 className="t-body-lg">Publish windows</h2>
        <div className="flex gap-3 mt-4 flex-wrap">
          {Object.entries(windows).map(([format, ws]: any) => (
            <div key={format} className="tile p-4">
              <span className="chip">{format}</span>
              <div className="flex gap-2 mt-2 flex-wrap">
                {(ws || []).map((w: string) => <span key={w} className="mono text-[13px] text-[#ccff00]">{w}</span>)}
              </div>
            </div>
          ))}
        </div>
        <p className="t-caption mt-4">
          The scheduler computes the next slot per window in the channel timezone; buffer and per-week caps apply.
          {Object.entries(data?.videosPerWeek || {}).map(([f, n]: any) => ` ${f}: ${n}/week.`)}
        </p>
      </div>
    </div>
  );
}
