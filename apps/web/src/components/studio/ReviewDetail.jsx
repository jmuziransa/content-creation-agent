"use client";

import { useEffect, useState } from "react";
import { Check, Clock3, Play, RotateCcw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import QAChecks from "@/components/studio/QAChecks";
import ProvenanceBlock from "@/components/studio/ProvenanceBlock";
import StatusPill from "@/components/studio/StatusPill";
import { fmtDateTime, fmtDuration, fmtMoney } from "@/lib/studio/format";
import { modeOf } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

export default function ReviewDetail({ production, channel, history = [], onApprove, onReject, onReschedule, onCancel }) {
  const [rejecting, setRejecting] = useState(false);
  const [notes, setNotes] = useState("");
  const [rescheduling, setRescheduling] = useState(false);

  useEffect(() => {
    setRejecting(false);
    setNotes("");
  }, [production?.id]);

  if (!production) {
    return (
      <div className="panel flex min-h-[420px] items-center justify-center p-8 text-center">
        <p className="max-w-xs text-[13px] leading-relaxed text-muted-foreground">
          Select a production on the left to read the script, checks and provenance before deciding.
        </p>
      </div>
    );
  }

  const actionable = production.status === "needs_review";
  const score = Math.round((production.quality?.score || 0) * 100);

  return (
    <div className="panel overflow-hidden">
      <div
        className="relative h-40 sm:h-48"
        style={{
          backgroundImage: `linear-gradient(135deg, hsl(${production.thumbnailHue} 48% 22%), hsl(${
            production.thumbnailHue + 38
          } 42% 8%))`,
        }}
      >
        <div className="grain absolute inset-0 opacity-50" />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/25 backdrop-blur">
            <Play className="h-4 w-4 fill-white/80 text-white/80" />
          </span>
        </div>
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/60 to-transparent p-4">
          <div className="min-w-0">
            <p className="text-[11px] text-white/60">{channel?.name}</p>
            <p className="mt-0.5 inline-flex items-center gap-2 text-[11px] text-white/70 num">
              <Clock3 className="h-3 w-3" />
              {fmtDuration(production.durationSeconds)}
              <span className="text-white/30">·</span>
              {production.aspectRatio}
            </p>
          </div>
          <span className="rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[10.5px] text-white/75 backdrop-blur">
            {production.format === "long" ? "Long-form" : "Short"} · {modeOf(production.modeId)}
          </span>
        </div>
      </div>

      <div className="space-y-5 p-5">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <StatusPill status={production.status} />
            <span className="num text-[11px] text-muted-foreground">QA {score}</span>
            <span className="text-border">·</span>
            <span className="num text-[11px] text-muted-foreground">{fmtMoney(production.cost)} spent</span>
            <span className="text-border">·</span>
            <span className="text-[11px] text-muted-foreground">{fmtDateTime(production.createdAt)}</span>
          </div>
          <h2 className="font-heading text-[19px] font-semibold leading-snug tracking-[-0.015em] text-foreground">
            {production.title}
          </h2>
          {production.hook && (
            <p className="mt-2 border-l-2 border-[hsl(var(--primary)/0.4)] pl-3 text-[13px] leading-relaxed text-muted-foreground">
              {production.hook}
            </p>
          )}
        </div>

        {production.error && (
          <p className="rounded-lg border border-[hsl(var(--status-failed)/0.25)] bg-[hsl(var(--status-failed)/0.06)] px-3 py-2 text-[12px] leading-relaxed text-[hsl(var(--status-failed))]">
            {production.error}
          </p>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <QAChecks checks={production.quality?.checks} score={production.quality?.score} />
          <ProvenanceBlock production={production} />
        </div>

        {production.beats?.length > 0 && (
          <div>
            <p className="label-caps mb-2">Script beats</p>
            <ol className="space-y-2">
              {production.beats.map((beat, i) => (
                <li key={beat} className="flex gap-2.5 text-[12.5px] leading-relaxed text-muted-foreground">
                  <span className="num shrink-0 text-[11px] text-muted-foreground/70">0{i + 1}</span>
                  <span>{beat}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div>
          <p className="label-caps mb-2">Packaging</p>
          <div className="space-y-2 text-[12.5px]">
            <p className="text-foreground">{production.packaging?.title}</p>
            {production.packaging?.hashtags?.length > 0 && (
              <p className="text-muted-foreground">{production.packaging.hashtags.join(" ")}</p>
            )}
            {production.packaging?.thumbnailConcept && (
              <p className="text-muted-foreground">Thumbnail: {production.packaging.thumbnailConcept}</p>
            )}
          </div>
        </div>

        {production.reviewNotes && (
          <div className="rounded-lg border border-border/80 bg-white/[0.02] px-3 py-2">
            <p className="label-caps mb-1">Your feedback</p>
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">{production.reviewNotes}</p>
          </div>
        )}

        {history.length > 0 && (
          <div>
            <p className="label-caps mb-2">History</p>
            <ul className="space-y-1.5">
              {history.map((entry) => (
                <li key={entry.id} className="flex items-baseline gap-2 text-[11.5px] text-muted-foreground">
                  <span className="num shrink-0">{fmtDateTime(entry.createdAt)}</span>
                  <span
                    className={cn(
                      "shrink-0",
                      entry.decision === "approved"
                        ? "text-[hsl(var(--status-live))]"
                        : "text-[hsl(var(--status-failed))]",
                    )}
                  >
                    {entry.decision}
                  </span>
                  {entry.notes && <span className="truncate">— {entry.notes}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {actionable ? (
          <div className="space-y-3 border-t border-border/70 pt-4">
            {rejecting && (
              <textarea
                autoFocus
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="What needs to change? Be specific — this goes back into the script."
                className="min-h-[84px] w-full rounded-lg border border-border bg-white/[0.02] px-3 py-2 text-[13px] leading-relaxed text-foreground placeholder:text-muted-foreground/60 focus:border-[hsl(var(--status-failed)/0.5)] focus:outline-none"
              />
            )}
            <div className="flex flex-wrap items-center gap-2">
              {!rejecting ? (
                <>
                  <Button size="sm" className="h-9 gap-1.5" onClick={() => onApprove(production.id)}>
                    <Check className="h-3.5 w-3.5" />
                    Approve & queue
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 gap-1.5 border-[hsl(var(--status-failed)/0.3)] text-[hsl(var(--status-failed))] hover:bg-[hsl(var(--status-failed)/0.08)]"
                    onClick={() => setRejecting(true)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Request changes
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    size="sm"
                    className="h-9 gap-1.5 bg-[hsl(var(--status-failed))] text-white hover:bg-[hsl(var(--status-failed)/0.9)]"
                    disabled={!notes.trim()}
                    onClick={() => onReject(production.id, notes.trim())}
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send back with notes
                  </Button>
                  <Button size="sm" variant="ghost" className="h-9" onClick={() => setRejecting(false)}>
                    Cancel
                  </Button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="border-t border-border/70 pt-4">
            {(production.status === "publish_queued" || production.status === "scheduled") && onReschedule ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                {rescheduling ? (
                  <form
                    className="flex flex-1 flex-wrap items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const value = e.currentTarget.elements.scheduledFor.value;
                      if (value) onReschedule(production, new Date(value).toISOString());
                      setRescheduling(false);
                    }}
                  >
                    <input
                      type="datetime-local"
                      name="scheduledFor"
                      defaultValue={production.scheduledFor ? production.scheduledFor.slice(0, 16) : ""}
                      className="h-9 rounded-lg border border-border bg-white/[0.03] px-3 text-[13px] text-foreground"
                    />
                    <Button type="submit" size="sm" className="h-8 text-[12.5px]">
                      <Clock3 className="mr-1.5 h-3.5 w-3.5" />
                      Move window
                    </Button>
                    <Button type="button" size="sm" variant="ghost" className="h-8 text-[12.5px]" onClick={() => setRescheduling(false)}>
                      Keep
                    </Button>
                  </form>
                ) : (
                  <p className="text-[12px] text-muted-foreground">
                    Approved. Publishing {production.scheduledFor ? fmtDateTime(production.scheduledFor) : "at the next window"}.
                  </p>
                )}
                <div className="flex items-center gap-2">
                  {!rescheduling && (
                    <Button size="sm" variant="outline" className="h-8 gap-1.5 text-[12.5px]" onClick={() => setRescheduling(true)}>
                      <Clock3 className="h-3.5 w-3.5" />
                      Reschedule
                    </Button>
                  )}
                  {onCancel && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 gap-1.5 text-[12.5px] text-[hsl(var(--status-failed))] hover:bg-[hsl(var(--status-failed)/0.08)]"
                      onClick={() => onCancel(production)}
                    >
                      Cancel publish
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-muted-foreground">
                {production.status === "published"
                  ? `Live since ${fmtDateTime(production.publishedAt)}.`
                  : "No action available for this production."}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}