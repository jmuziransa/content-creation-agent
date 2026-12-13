"use client";

import { useSearch, useNavigate } from "@/lib/nav";
import { useState } from "react";
import { Inbox } from "lucide-react";
import { toast } from "sonner";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import ReviewDetail from "@/components/studio/ReviewDetail";
import StatusPill from "@/components/studio/StatusPill";
import { useStudio } from "@/lib/studio/StudioProvider";
import { fmtDateTime, fmtMoney } from "@/lib/studio/format";
import { channelOf, pendingReview, publishQueue, qualityTone } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "pending", label: "Needs review" },
  { id: "queue", label: "Publish queue" },
  { id: "decided", label: "Decided" },
];

function ReviewPage() {
  const { production: selectedId } = useSearch();
  const navigate = useNavigate();
  const { state, activeChannelId, approve, reject, rescheduleTarget, cancelTarget } = useStudio();
  const [tab, setTab] = useState("pending");

  const pending = pendingReview(state, activeChannelId);
  const queue = publishQueue(state, activeChannelId);
  const decided = state.productions
    .filter((p) => ["rejected", "published", "failed"].includes(p.status))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 12);

  const lists = { pending, queue, decided };
  const list = lists[tab];
  const selected =
    state.productions.find((p) => p.id === selectedId) || list[0] || pending[0] || null;
  const history = selected ? state.reviews.filter((r) => r.productionId === selected.id) : [];
  const avgScore = pending.length
    ? Math.round((pending.reduce((s, p) => s + (p.quality?.score || 0), 0) / pending.length) * 100)
    : 0;

  const select = (id) => navigate({ to: "/review", search: { production: id }, replace: true });

  const handleApprove = (id) => {
    approve(id);
    const next = pending.find((p) => p.id !== id);
    if (next) select(next.id);
    toast.success("Approved and queued", { description: "It moves to the publish queue at the next window." });
  };

  const handleReject = (id, notes) => {
    reject(id, notes);
    const next = pending.find((p) => p.id !== id);
    if (next) select(next.id);
    toast("Sent back with notes", { description: "The script returns to production with your feedback." });
  };

  // queue edits: the production's first queued target is the one that moves
  const handleReschedule = (production, scheduledFor) => {
    const target = (production.targets || []).find((t) => t.status === "queued") || (production.targets || [])[0];
    if (!target?.id) {
      toast.error("No publish target on this production");
      return;
    }
    rescheduleTarget(production.id, target.id, scheduledFor);
    toast.success("Publish window moved", { description: fmtDateTime(scheduledFor) });
  };

  const handleCancel = (production) => {
    const target = (production.targets || []).find((t) => t.status === "queued") || (production.targets || [])[0];
    if (!target?.id) {
      toast.error("No publish target on this production");
      return;
    }
    cancelTarget(production.id, target.id);
    toast("Publish cancelled", { description: "The production returns to the review gate." });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Approval gate"
        title="Review"
        description={
          pending.length
            ? `${pending.length} waiting · average QA ${avgScore} · ${queue.length} already queued to publish.`
            : "Nothing waiting for a decision right now."
        }
      />

      <div className="grid gap-6 lg:grid-cols-[330px_1fr]">
        <div className="space-y-3">
          <div className="flex rounded-lg border border-border/80 bg-white/[0.02] p-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  "flex-1 rounded-md px-2 py-1.5 text-[12px] transition-colors",
                  tab === t.id
                    ? "bg-white/[0.07] text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
                <span className="num ml-1 text-[10.5px] text-muted-foreground">{lists[t.id].length}</span>
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {list.length === 0 && (
              <EmptyState
                icon={Inbox}
                title={tab === "pending" ? "Queue is clear" : "Nothing here yet"}
                body={
                  tab === "pending"
                    ? "Every production has a decision. New ones land here after QA."
                    : "Items appear here as the pipeline moves."
                }
              />
            )}
            {list.map((production) => {
              const active = selected?.id === production.id;
              const score = Math.round((production.quality?.score || 0) * 100);
              return (
                <button
                  key={production.id}
                  type="button"
                  onClick={() => select(production.id)}
                  className={cn(
                    "w-full rounded-lg border p-3 text-left transition-colors duration-150",
                    active
                      ? "border-[hsl(var(--primary)/0.45)] bg-[hsl(var(--primary)/0.06)]"
                      : "border-border/80 bg-white/[0.015] hover:border-white/[0.16]",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-2 text-[12.5px] font-medium leading-snug text-foreground">
                      {production.title}
                    </p>
                    <span
                      className={cn(
                        "num mt-0.5 shrink-0 text-[10.5px]",
                        qualityTone(production.quality?.score) === "live"
                          ? "text-[hsl(var(--status-live))]"
                          : qualityTone(production.quality?.score) === "review"
                            ? "text-[hsl(var(--status-review))]"
                            : "text-[hsl(var(--status-failed))]",
                      )}
                    >
                      {score}
                    </span>
                  </div>
                  <p className="mt-1.5 flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                    <span className="truncate">{channelOf(state, production.channelId)?.name}</span>
                    <span className="text-border">·</span>
                    <span className="num">{fmtMoney(production.cost)}</span>
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <StatusPill status={production.status} dot={false} className="px-1.5 py-0 text-[10px]" />
                    <span className="num text-[10px] text-muted-foreground/70">
                      {fmtDateTime(production.createdAt)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <ReviewDetail
          production={selected}
          channel={selected ? channelOf(state, selected.channelId) : null}
          history={history}
          onApprove={handleApprove}
          onReject={handleReject}
          onReschedule={handleReschedule}
          onCancel={handleCancel}
        />
      </div>
    </div>
  );
}
export default ReviewPage;
