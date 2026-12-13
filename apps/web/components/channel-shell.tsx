"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApi } from "@/lib/api";
import { AuthGate } from "@/components/auth-gate";
import { MODE_META } from "@/components/mode-views";
import { Skeleton } from "@/components/states";

// Shared channel-scoped shell: loads the channel, renders the header band
// (name · status · mode · content type) followed by the channel page TABS
// — the per-channel navigation lives here, in the page itself, not in the
// sidebar. Tabs: Overview, Pipeline, Calendar, Engagement, Settings.

export const CHANNEL_TABS = [
  ["overview", "Overview"],
  ["content", "Content"],
  ["pipeline", "Pipeline"],
  ["calendar", "Calendar"],
  ["engagement", "Engagement"],
  ["settings", "Settings"]
] as const;

export function ChannelShell({ channelId, children }: { channelId: string; children: (channel: any) => React.ReactNode }) {
  const { data, error, loading } = useApi<any>(`/api/channels/${channelId}`);
  if (loading) return <main className="max-w-7xl mx-auto px-6 py-10"><Skeleton rows={4} /></main>;
  if (error || !data?.channel) return (
    <main className="max-w-7xl mx-auto px-6 py-10">
      <div className="card p-10 text-center">
        <p className="t-body-lg text-on-canvas-subdued">Channel not found</p>
      </div>
    </main>
  );
  const channel = data.channel;
  return (
    <div>
      <ChannelHeader channel={channel} channelId={channelId} />
      <main className="max-w-7xl mx-auto px-6 py-8">{children(channel)}</main>
    </div>
  );
}

function contentType(channel: any): string {
  const formats = (channel.formats || []).map((f: any) => f.format);
  if (formats.includes("short") && formats.includes("long")) return "Shorts + long-form";
  if (formats.includes("short")) return "Shorts";
  if (formats.includes("long")) return "Long-form videos";
  return "No formats configured";
}

function ChannelHeader({ channel, channelId }: { channel: any; channelId: string }) {
  const pathname = usePathname();
  const modeLabel = String(channel.mode_id || "").replace(/_/g, " ");
  // mode accent: every mode owns a color, carried through the header chip
  const accent = MODE_META[channel.mode_id]?.accent || "var(--ok)";
  return (
    <div className="border-b border-hairline bg-canvas-raised/40">
      <div className="max-w-7xl mx-auto px-6 pt-5">
        {/* identity row */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-4 flex-wrap">
            <h1 className="t-heading-md text-white">{channel.name}</h1>
            <span className={`chip ${channel.status === "active" ? "chip-ok" : "chip-warn"}`}>{channel.status}</span>
            {/* brief mode box: mode only — the engine is implied (one engine per mode) */}
            <span className="chip" style={{ color: accent, borderColor: `${accent}66` }}>mode · {modeLabel}</span>
            <span className="chip">{contentType(channel)}</span>
          </div>
          <p className="t-caption max-w-md truncate">{channel.description || channel.slug}</p>
        </div>

        {/* channel page tabs — the navigation the user asked to live in the page */}
        <nav className="flex gap-1 mt-4 -mb-px overflow-x-auto">
          {CHANNEL_TABS.map(([slug, label]) => {
            const href = `/channels/${channelId}/${slug}`;
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={slug}
                href={href}
                className={`px-4 py-2.5 rounded-t-lg t-body-md whitespace-nowrap border border-b-0 ${active ? "bg-canvas border-hairline text-white" : "border-transparent text-ink-subdued hover:text-on-canvas-subdued hover:bg-canvas-deep/60"}`}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

export { AuthGate };
