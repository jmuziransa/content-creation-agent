"use client";

import { cn } from "@/lib/utils";

const TONES = {
  live: "st-live text-[hsl(var(--st))] bg-[hsl(var(--st)/0.10)] border-[hsl(var(--st)/0.26)]",
  review: "st-review text-[hsl(var(--st))] bg-[hsl(var(--st)/0.10)] border-[hsl(var(--st)/0.26)]",
  failed: "st-failed text-[hsl(var(--st))] bg-[hsl(var(--st)/0.10)] border-[hsl(var(--st)/0.26)]",
  publishing:
    "st-publishing text-[hsl(var(--st))] bg-[hsl(var(--st)/0.10)] border-[hsl(var(--st)/0.26)]",
  muted: "st-muted text-[hsl(var(--st))] bg-white/[0.03] border-border",
};

const DOTS = {
  live: "bg-[hsl(var(--status-live))]",
  review: "bg-[hsl(var(--status-review))]",
  failed: "bg-[hsl(var(--status-failed))]",
  publishing: "bg-[hsl(var(--status-publishing))]",
  muted: "bg-[hsl(220_9%_58%)]",
};

const STATUS = {
  needs_review: { label: "Review needed", tone: "review" },
  publish_queued: { label: "Publishing", tone: "publishing" },
  scheduled: { label: "Scheduled", tone: "publishing" },
  published: { label: "Live", tone: "live" },
  failed: { label: "QA failed", tone: "failed" },
  rejected: { label: "Changes requested", tone: "failed" },
  running: { label: "Running", tone: "publishing" },
  queued: { label: "Queued", tone: "muted" },
  done: { label: "Done", tone: "live" },
  processing: { label: "Processing", tone: "publishing" },
  ready: { label: "Ready", tone: "live" },
  pass: { label: "Pass", tone: "live" },
  warn: { label: "Warn", tone: "review" },
  fail: { label: "Fail", tone: "failed" },
  draft: { label: "Draft", tone: "muted" },
  live: { label: "Live", tone: "live" },
  paused: { label: "Paused", tone: "muted" },
};

export default function StatusPill({ status, label, tone, dot = true, className }) {
  const meta = STATUS[status] || { label: status, tone: "muted" };
  const resolvedTone = tone || meta.tone;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5 whitespace-nowrap",
        TONES[resolvedTone],
        className,
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", DOTS[resolvedTone])} />}
      {label || meta.label}
    </span>
  );
}