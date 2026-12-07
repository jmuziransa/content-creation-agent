"use client";

import { use } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { useApi, timeAgo } from "@/lib/api";

export default function ChannelEngagementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell channelId={id}>
        {channel => <EngagementBody channelId={id} />}
      </ChannelShell>
    </AuthGate>
  );
}

function EngagementBody({ channelId }: { channelId: string }) {
  const { data } = useApi<any>(`/api/channels/${channelId}/engagement`);
  const comments = data?.comments || [];

  return (
    <div>
      <h2 className="t-heading-md">Audience engagement</h2>
      <p className="t-caption mt-1 mb-6">Comments sync after publishing. Replies post only after you approve them.</p>
      {comments.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="t-body-lg text-[#d9d9d9]">No comments yet</p>
          <p className="t-caption mt-1">{data?.note || "Connect a platform account and publish — comments sync per platform."}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {comments.map((c: any) => (
            <div key={c.id} className="card p-5">
              <div className="flex items-center gap-3">
                <span className="chip">{c.platform}</span>
                <span className="t-body-md text-white">{c.author}</span>
                <span className="t-caption">♥ {c.likes}</span>
                <span className="t-caption">{timeAgo(c.created_at)}</span>
                <span className={`chip ${c.status === "spam" ? "chip-error" : c.status === "new" ? "chip-ok" : ""}`}>{c.status}</span>
              </div>
              <p className="t-body-md text-[#d9d9d9] mt-2">{c.text}</p>
              {c.reply_draft && (
                <div className="tile p-3 mt-3">
                  <span className="t-caption">reply draft (needs your approval)</span>
                  <p className="t-body-md text-white mt-1">{c.reply_draft}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
