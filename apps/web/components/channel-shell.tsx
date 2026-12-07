"use client";

import { useApi } from "@/lib/api";
import { AuthGate } from "@/components/auth-gate";

// Shared channel-scoped shell: loads the channel and renders a brief
// header — the mode support box (mode only, not the tool chain) and a
// short content-type line. Navigation lives in the left sidebar.

export function ChannelShell({ channelId, children }: { channelId: string; children: (channel: any) => React.ReactNode }) {
  const { data, error, loading } = useApi<any>(`/api/channels/${channelId}`);
  if (loading) return <main className="max-w-7xl mx-auto px-6 py-10 t-body-md text-[#8a8781]">Loading channel…</main>;
  if (error || !data?.channel) return (
    <main className="max-w-7xl mx-auto px-6 py-10">
      <div className="card p-10 text-center">
        <p className="t-body-lg text-[#d9d9d9]">Channel not found</p>
      </div>
    </main>
  );
  const channel = data.channel;
  return (
    <div>
      <ChannelHeader channel={channel} />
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

function ChannelHeader({ channel }: { channel: any }) {
  const modeLabel = String(channel.mode_id || "").replace(/_/g, " ");
  return (
    <div className="border-b border-[#35322d]">
      <div className="max-w-7xl mx-auto px-6 py-5 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-4 flex-wrap">
          <h1 className="t-heading-md text-white">{channel.name}</h1>
          <span className={`chip ${channel.status === "active" ? "chip-ok" : "chip-warn"}`}>{channel.status}</span>
          {/* brief mode box: mode only — the engine is implied (one engine per mode) */}
          <span className="chip chip-lime">mode · {modeLabel}</span>
          <span className="chip">{contentType(channel)}</span>
        </div>
        <p className="t-caption max-w-md truncate">{channel.description || channel.slug}</p>
      </div>
    </div>
  );
}

export { AuthGate };
