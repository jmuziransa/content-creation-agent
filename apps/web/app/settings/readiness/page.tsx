"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, useApi } from "@/lib/api";

// Readiness — moved from the channel pages into Settings (user call).
// A verified check of every provider, engine, format and platform for the
// selected channel, before the channel is allowed to run on its own.
//
// QA round 2: the run button is the primary action, a full pass gets a
// prominent green "Ready for automation" banner, and every failing check
// deep-links to the page where it can actually be fixed.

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
        <div className="flex items-center gap-3 flex-wrap">
          <select className="field max-w-56" value={channelId} onChange={e => setChannelId(e.target.value)} aria-label="Channel">
            <option value="" disabled>select channel…</option>
            {channels.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {/* whitespace-nowrap + shrink-0: the pill is a fixed 44px tall —
              squeezing it wrapped (and clipped) the label mid-word (QA v4) */}
          <button className="btn-primary whitespace-nowrap shrink-0" onClick={refresh} disabled={loading || !channelId}>{loading ? "Checking…" : "Run verified check"}</button>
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
          {allOk ? (
            // QA round 2: an unmissable green state — automation may run
            <div className="tile p-5 mb-4 border border-[#9bd94e]/40 bg-[#9bd94e]/5 flex items-center gap-3">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="text-[#9bd94e] shrink-0">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
                <path d="M8 12.5l2.5 2.5L16 9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div>
                <div className="t-body-lg text-[#9bd94e]">Ready for automation</div>
                <div className="t-caption text-[#8a8781] mt-0.5">All checks green — scheduled generation can run on its own.</div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 mb-4">
              <span className="chip chip-warn">NOT READY</span>
              <span className="t-caption">Fix the failing checks to activate automation — each one links to where it's fixed.</span>
            </div>
          )}
          <div className="mt-2 flex flex-col gap-2">
            {checks.map((c: any) => {
              const fix = c.ok ? null : fixTarget(c.name, channelId);
              return (
                <div key={c.name} className="flex items-center justify-between tile p-4 gap-3 flex-wrap">
                  <span className="t-body-md text-white capitalize">{c.name}</span>
                  <span className="flex items-center gap-3 flex-wrap justify-end">
                    <span className="t-caption">{c.detail}</span>
                    <span className={`chip ${c.ok ? "chip-ok" : "chip-error"}`}>{c.ok ? "pass" : "fail"}</span>
                    {fix && (
                      <Link href={fix.href} className="btn-ghost !py-1.5">{fix.label} →</Link>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// deep-link targets for failing checks (QA round 2): providers are global
// settings; engine/formats/publish targets/platform accounts live in the
// channel's own settings page.
function fixTarget(name: string, channelId: string): { href: string; label: string } | null {
  if (/provider$/.test(name)) return { href: "/settings/providers", label: "Fix in Providers" };
  if (name === "render engine" || name === "formats" || name === "publish targets" || name === "platform accounts") {
    return { href: `/channels/${channelId}/settings`, label: "Fix in channel settings" };
  }
  return null;
}
