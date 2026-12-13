"use client";

import Link from "next/link";
import { useApi } from "@/lib/api";

// Channel list: the landing page when you open /channels — shows every
// channel you own with live status, a quick create button, and direct
// links to the per-channel sections.
export function ChannelListBody() {
  const { data } = useApi<{ channels: Array<{ id: string; name: string; slug: string; mode_id: string; status: string }> }>("/api/channels");
  const channels = (data?.channels || []);
  const active = channels.filter(c => c.status === "active");
  const draft = channels.filter(c => c.status === "draft");
  const archived = channels.filter(c => c.status === "archived");

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <h1 className="t-heading-lg">Channels</h1>
        <Link href="/channels/new" className="btn-primary">+ create channel</Link>
      </div>

      {channels.length === 0 && (
        <div className="card p-10 text-center">
          <p className="t-body-md text-on-canvas-subdued mb-6">No channels yet. Create your first one to start generating.</p>
          <Link href="/channels/new" className="btn-primary">Create channel</Link>
        </div>
      )}

      {active.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="t-body-lg flex items-center gap-2">
            Active <span className="chip chip-lime">{active.length}</span>
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {active.map(c => <ChannelCard key={c.id} channel={c} />)}
          </div>
        </section>
      )}

      {draft.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="t-body-lg flex items-center gap-2">
            Draft <span className="chip">{draft.length}</span>
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {draft.map(c => <ChannelCard key={c.id} channel={c} />)}
          </div>
        </section>
      )}

      {archived.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="t-body-lg flex items-center gap-2">
            Archived <span className="chip chip-error">{archived.length}</span>
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {archived.map(c => <ChannelCard key={c.id} channel={c} />)}
          </div>
        </section>
      )}
    </div>
  );
}

function ChannelCard({ channel }: { channel: any }) {
  const modeLabel = channel.mode_id?.replace(/_/g, " ") || "—";
  const fmtStatus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return (
    <Link href={`/channels/${channel.id}/overview`} className="card p-5 hover:border-primary transition">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="t-body-lg truncate">{channel.name}</h3>
            <span className={`chip ${channel.status === "active" ? "chip-lime" : channel.status === "draft" ? "" : "chip-error"}`}>
              {fmtStatus(channel.status)}
            </span>
          </div>
          <p className="t-caption text-on-canvas-subdued mt-1 truncate">{channel.description || "No description"}</p>
          <div className="flex items-center gap-3 mt-3 text-[12px] text-on-canvas-subdued">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-primary" />
              {modeLabel}
            </span>
            <span>{channel.updated_at ? new Date(channel.updated_at).toLocaleDateString() : "—"}</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0">
          <Link href={`/channels/${channel.id}/pipeline`} className="btn-ghost w-full text-left">Pipeline →</Link>
          <Link href={`/channels/${channel.id}/settings`} className="btn-ghost w-full text-left">Settings →</Link>
        </div>
      </div>
    </Link>
  );
}