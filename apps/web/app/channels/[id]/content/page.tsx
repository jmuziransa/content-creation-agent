"use client";

import { use, useState } from "react";
import Link from "next/link";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { ReviewDialog } from "@/components/channel-pipeline";
import { useApi, fmtDuration, timeAgo } from "@/lib/api";

// Channel Content library (QA v4): everything this channel has produced —
// thumbnails, status, publish dates, platforms and quick actions — so each
// channel page doubles as its own content library, not just configuration.

export default function ContentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell key={id} channelId={id}>
        {() => <ContentLibrary channelId={id} />}
      </ChannelShell>
    </AuthGate>
  );
}

const FILTERS = [
  ["all", "All"],
  ["published", "Published"],
  ["scheduled", "Scheduled"],
  ["review", "In review"],
  ["draft", "Drafts"],
  ["failed", "Failed"]
] as const;

const STATUS_CHIP: Record<string, string> = {
  published: "chip-ok",
  scheduled: "chip-warn",
  review: "chip-warn",
  draft: "",
  failed: "chip-error",
  rejected: "chip-error"
};

function ContentLibrary({ channelId }: { channelId: string }) {
  const { data, loading } = useApi<any>(`/api/channels/${channelId}/content`);
  const items: any[] = data?.items || [];
  const counts: any = data?.counts || {};
  const [filter, setFilter] = useState<string>("all");
  const [viewId, setViewId] = useState<string | null>(null);

  const filtered = filter === "all" ? items : items.filter(i => i.display_status === filter);

  return (
    <div>
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h2 className="t-heading-md">Content</h2>
          <p className="t-caption mt-1">
            every video this channel has produced — status, platforms and quick actions in one library
          </p>
        </div>
        <Link href={`/channels/${channelId}/pipeline`} className="btn-ghost">Open pipeline →</Link>
      </div>

      {/* filter chips with counts */}
      <div className="flex flex-wrap items-center gap-2 mt-5">
        {FILTERS.map(([key, label]) => (
          <button key={key} disabled={key !== "all" && !counts[key]}
            className={`chip cursor-pointer ${filter === key ? "chip-ok" : ""} ${key !== "all" && !counts[key] ? "opacity-40 cursor-not-allowed" : ""}`}
            onClick={() => setFilter(key)}>
            {label}{key !== "all" && counts[key] ? ` · ${counts[key]}` : ""}
          </button>
        ))}
      </div>

      {loading && items.length === 0 ? (
        <p className="t-caption mt-6">loading…</p>
      ) : items.length === 0 ? (
        <div className="card p-10 text-center mt-6">
          <p className="t-body-md text-[#d9d9d9]">Nothing produced yet.</p>
          <p className="t-caption mt-1">Generate videos in the pipeline — they land here automatically.</p>
          <Link href={`/channels/${channelId}/pipeline`} className="btn-secondary mt-4">Go to pipeline</Link>
        </div>
      ) : filtered.length === 0 ? (
        <p className="t-caption mt-6">No items in this bucket.</p>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5 mt-6">
          {filtered.map(p => (
            <ContentCard key={p.id} p={p} channelId={channelId} onView={() => setViewId(p.id)} />
          ))}
        </div>
      )}

      {viewId && (
        <ReviewDialog channelId={channelId} productionId={viewId} onClose={() => setViewId(null)} />
      )}
    </div>
  );
}

function ContentCard({ p, channelId, onView }: { p: any; channelId: string; onView: () => void }) {
  const vertical = p.format === "short" || p.aspect_ratio === "9:16";
  const dateLabel =
    p.display_status === "published" ? "published" :
    p.display_status === "scheduled" ? "scheduled" : "created";
  return (
    <div className="card overflow-hidden flex flex-col">
      <button onClick={onView} className="block w-full text-left" title="open details">
        <div className={`${vertical ? "aspect-[9/16] max-h-[420px]" : "aspect-video"} bg-[#1c180d] relative`}>
          {p.thumbnail_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.thumbnail_url} alt={p.title} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full grid place-items-center t-caption">no thumbnail</div>
          )}
          <span className={`chip absolute top-3 left-3 ${STATUS_CHIP[p.display_status] || ""}`}>
            {p.display_status === "review" ? "in review" : p.display_status}
          </span>
          {p.simulated && <span className="chip absolute top-3 right-3">simulated</span>}
        </div>
      </button>
      <div className="p-4 flex flex-col flex-1">
        <div className="t-body-md text-white truncate" title={p.title}>{p.title || "untitled"}</div>
        <div className="t-caption mt-1">
          {p.format} · {fmtDuration(Number(p.duration_seconds) || 0)} · {dateLabel} {timeAgo(p.when)}
        </div>
        {p.platforms.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {p.platforms.map((pl: string) => <span key={pl} className="chip">{pl}</span>)}
          </div>
        )}
        <div className="flex flex-wrap gap-2 mt-auto pt-4">
          <button className="btn-ghost" onClick={onView}>View</button>
          {p.video_url ? (
            <a href={p.video_url} download className="btn-ghost">Download</a>
          ) : null}
          <Link href={`/channels/${channelId}/pipeline`} className="btn-ghost">Pipeline</Link>
        </div>
      </div>
    </div>
  );
}
