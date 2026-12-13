"use client";

import { use } from "react";
import { useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { api, useApi, fmt, timeAgo } from "@/lib/api";

// Audience engagement: summary KPIs from the metrics tables, the comment
// inbox with a reply workflow (write → approve → replied), and honest
// empty states until platform accounts are connected.

export default function ChannelEngagementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell key={id} channelId={id}>
        {() => <EngagementBody channelId={id} />}
      </ChannelShell>
    </AuthGate>
  );
}

function EngagementBody({ channelId }: { channelId: string }) {
  const engagementQ = useApi<any>(`/api/channels/${channelId}/engagement`);
  const analyticsQ = useApi<any>(`/api/channels/${channelId}/analytics`);
  const { data } = engagementQ;
  const { data: analytics } = analyticsQ;

  const comments = data?.comments || [];
  const t = analytics?.totals || {};
  const engagementRate = t.views ? Math.round(((t.likes || 0) + (t.comments || 0)) / t.views * 1000) / 10 : null;

  return (
    <div className="flex flex-col gap-8">
      {/* summary — live from the metrics table */}
      <div>
        <h2 className="t-heading-md">Audience engagement</h2>
        <p className="t-caption mt-1 mb-5">Views, likes and comments sync from connected platforms; studio plays count from this console.</p>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <Kpi label="Views · 30d" value={fmt(t.views)} />
          <Kpi label="Likes" value={fmt(t.likes)} />
          <Kpi label="Comments" value={fmt(t.comments)} />
          <Kpi label="Engagement rate" value={engagementRate !== null ? `${engagementRate}%` : "—"} />
          <Kpi label="Awaiting reply" value={String(comments.filter((c: any) => c.status === "new").length)} />
        </div>
      </div>

      {/* comment inbox */}
      <div>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="t-heading-md">Comments</h2>
          <button className="btn-ghost" onClick={() => { engagementQ.refresh(); analyticsQ.refresh(); }}>↻ Sync</button>
        </div>
        <p className="t-caption mt-1 mb-5">Comments sync after publishing. Replies post only after you approve them.</p>

        {comments.length === 0 ? (
          <div className="card p-10 text-center">
            <p className="t-body-lg text-on-canvas-subdued">No comments yet</p>
            <p className="t-caption mt-1">{data?.note || "Connect a platform account and publish — comments sync per platform."}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {comments.map((c: any) => (
              <CommentRow key={c.id} channelId={channelId} c={c} onChanged={() => engagementQ.refresh()} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CommentRow({ channelId, c, onChanged }: { channelId: string; c: any; onChanged: () => void }) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);

  async function saveReply() {
    if (!reply.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/channels/${channelId}/engagement/comments/${c.id}/reply`, {
        method: "POST",
        body: JSON.stringify({ text: reply.trim() })
      });
      setReply("");
      setDrafting(false);
      onChanged();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function decide(kind: "approve" | "reject") {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/channels/${channelId}/engagement/comments/${c.id}/${kind}`, { method: "POST" });
      onChanged();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-5">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="chip">{c.platform}</span>
        <span className="t-body-md text-white">{c.author}</span>
        <span className="t-caption">♥ {c.likes}</span>
        <span className="t-caption">{timeAgo(c.created_at)}</span>
        <span className={`chip ${c.status === "spam" ? "chip-error" : c.status === "new" ? "chip-ok" : c.status === "replied" ? "chip-lime" : ""}`}>{c.status}</span>
      </div>
      <p className="t-body-md text-on-canvas-subdued mt-2">{c.text}</p>

      {c.reply_draft && (
        <div className="tile p-3 mt-3">
          <span className="t-caption">reply draft (needs your approval)</span>
          <p className="t-body-md text-white mt-1">{c.reply_draft}</p>
          {c.status === "new" && (
            <div className="flex gap-2 mt-3">
              <button className="btn-primary" disabled={busy} onClick={() => decide("approve")}>Approve reply</button>
              <button className="btn-ghost" disabled={busy} onClick={() => decide("reject")}>Dismiss</button>
            </div>
          )}
        </div>
      )}

      {!c.reply_draft && c.status === "new" && (
        drafting ? (
          <div className="mt-3 flex flex-col gap-2">
            <textarea className="field" rows={2} placeholder="Write a reply" value={reply} onChange={e => setReply(e.target.value)} />
            <div className="flex gap-2">
              <button className="btn-primary" disabled={busy || !reply.trim()} onClick={saveReply}>Save reply draft</button>
              <button className="btn-ghost" onClick={() => setDrafting(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2 mt-3">
            <button className="btn-ghost" onClick={() => setDrafting(true)}>Reply…</button>
            <button className="btn-ghost" disabled={busy} onClick={() => decide("reject")}>Mark spam</button>
          </div>
        )
      )}

      {error && <p role="alert" className="t-caption text-error mt-2">{error}</p>}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-5">
      <div className="t-caption">{label}</div>
      <div className="t-heading-lg mt-1">{value}</div>
    </div>
  );
}
