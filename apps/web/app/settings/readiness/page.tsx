"use client";

import { useEffect, useState } from "react";
import { api, useApi } from "@/lib/api";

// Readiness — moved from the channel pages into Settings (user call).
// A verified check of every provider, engine, format and platform for the
// selected channel, before the channel is allowed to run on its own.

export default function ReadinessPage() {
  const channelsQ = useApi<any>("/api/channels");
  const channels = channelsQ.data?.channels || [];
  const [channelId, setChannelId] = useState<string>("");

  // default to the first channel once loaded
  useEffect(() => {
    if (!channelId && channels.length) setChannelId(channels[0].id);
  }, [channels, channelId]);

  const { data, loading, refresh } = useApi<any>(channelId ? `/api/channels/${channelId}/readiness` : null);
  const checks = data?.checks || [];
  const allOk = checks.length > 0 && checks.every((c: any) => c.ok);

  return (
    <div>
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h2 className="t-heading-md">Readiness</h2>
          <p className="t-caption mt-1">Verified check of every provider, engine, format and platform before the channel runs on its own.</p>
        </div>
        <div className="flex items-center gap-3">
          <select className="field max-w-56" value={channelId} onChange={e => setChannelId(e.target.value)} aria-label="Channel">
            <option value="" disabled>select channel…</option>
            {channels.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="btn-secondary" onClick={refresh} disabled={loading || !channelId}>{loading ? "Checking…" : "Run verified check"}</button>
        </div>
      </div>

      {!channelId ? (
        <div className="card p-10 text-center mt-6">
          <p className="t-body-md text-[#d9d9d9]">No channels yet — create one to run readiness checks.</p>
        </div>
      ) : checks.length === 0 && !loading ? (
        <div className="card p-10 text-center mt-6">
          <p className="t-body-md text-[#8a8781]">Run the check to see this channel's readiness.</p>
        </div>
      ) : (
        <div className="card p-6 mt-6">
          <div className="flex items-center gap-3">
            <span className={`chip ${allOk ? "chip-ok" : "chip-warn"}`}>{allOk ? "READY" : "NOT READY"}</span>
            <span className="t-caption">{data?.status === "pass" ? "All checks green — scheduled generation can run." : "Fix the failing checks to activate automation."}</span>
          </div>
          <div className="mt-4 flex flex-col gap-2">
            {checks.map((c: any) => (
              <div key={c.name} className="flex items-center justify-between tile p-4">
                <span className="t-body-md text-white capitalize">{c.name}</span>
                <span className="flex items-center gap-3">
                  <span className="t-caption">{c.detail}</span>
                  <span className={`chip ${c.ok ? "chip-ok" : "chip-error"}`}>{c.ok ? "pass" : "fail"}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
