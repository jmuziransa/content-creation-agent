"use client";

import { useApi } from "@/lib/api";
import { AuthGate } from "@/components/auth-gate";
import { ChannelTabs } from "@/components/shell";

// Shared channel-scoped shell: loads the channel, renders the tabs.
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
      <ChannelHeader channelId={channelId} channel={channel} />
      <ChannelTabs channelId={channelId} />
      <main className="max-w-7xl mx-auto px-6 py-8">{children(channel)}</main>
    </div>
  );
}

function ChannelHeader({ channelId, channel }: { channelId: string; channel: any }) {
  return (
    <div className="border-b border-[#35322d]">
      <div className="max-w-7xl mx-auto px-6 py-6 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="t-heading-md text-white">{channel.name}</h1>
            <span className={`chip ${channel.status === "active" ? "chip-ok" : "chip-warn"}`}>{channel.status}</span>
          </div>
          <p className="t-caption mt-1">
            {channel.description || channel.slug} · mode-locked to <span className="text-[#ccff00]">{channel.mode_id}</span> / {channel.harness_id} / {channel.engine_id}
          </p>
        </div>
      </div>
    </div>
  );
}

export { AuthGate };
