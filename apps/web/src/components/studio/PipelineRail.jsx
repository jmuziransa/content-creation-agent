"use client";

import { cn } from "@/lib/utils";

const SEG = {
  done: "bg-[hsl(var(--status-live)/0.6)]",
  running: "bg-[hsl(var(--status-publishing))]",
  failed: "bg-[hsl(var(--status-failed))]",
  queued: "bg-white/[0.08]",
};

export default function PipelineRail({ stages = [], showCaption = true, className }) {
  const done = stages.filter((s) => s.status === "done").length;
  const active = stages.find((s) => s.status === "running" || s.status === "failed");
  const tone = active?.status === "failed" ? "text-failed" : active ? "text-publishing" : "text-live";

  return (
    <div className={cn("w-full space-y-2", className)}>
      <div className="flex items-center gap-1" aria-hidden="true">
        {stages.map((s) => (
          <span
            key={s.key}
            title={`${s.label} · ${s.status}`}
            className={cn("h-[3px] flex-1 rounded-full transition-colors", SEG[s.status] || SEG.queued)}
          />
        ))}
      </div>
      {showCaption && (
        <div className="flex items-baseline justify-between gap-3 text-[11px]">
          <span className="num text-muted-foreground">
            {done}/{stages.length} stages
          </span>
          <span
            className={cn(
              "font-medium",
              active?.status === "failed"
                ? "text-[hsl(var(--status-failed))]"
                : active
                  ? "text-[hsl(var(--status-publishing))]"
                  : "text-[hsl(var(--status-live))]",
              tone,
            )}
          >
            {active ? active.label : "Complete"}
          </span>
        </div>
      )}
    </div>
  );
}