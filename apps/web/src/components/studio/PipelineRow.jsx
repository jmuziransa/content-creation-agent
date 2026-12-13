"use client";

import { useState } from "react";
import { Link } from "@/lib/nav";
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import PipelineRail from "@/components/studio/PipelineRail";
import StatusPill from "@/components/studio/StatusPill";
import { fmtMoney } from "@/lib/studio/format";
import { cn } from "@/lib/utils";

const DOT = {
  done: "bg-[hsl(var(--status-live))]",
  running: "bg-[hsl(var(--status-publishing))]",
  failed: "bg-[hsl(var(--status-failed))]",
  queued: "bg-white/20",
};

export default function PipelineRow({ title, subtitle, stages, status, cost, error, href, hrefLabel }) {
  const [open, setOpen] = useState(false);
  const perStage = cost ? cost / (stages?.length || 8) : 0;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="px-4 py-3.5 transition-colors hover:bg-white/[0.02]">
        <CollapsibleTrigger asChild>
          <button type="button" className="group grid w-full grid-cols-[1fr_auto] items-center gap-4 text-left md:grid-cols-[1.6fr_1fr_auto]">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-[13px] font-medium text-foreground">{title}</p>
                <StatusPill status={status} dot={false} className="px-1.5 py-0 text-[10px]" />
              </div>
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{subtitle}</p>
            </div>
            <div className="hidden w-full md:block">
              <PipelineRail stages={stages} showCaption={false} />
            </div>
            <div className="flex items-center gap-2">
              {cost !== undefined && (
                <span className="num hidden text-[11px] text-muted-foreground sm:inline">{fmtMoney(cost)}</span>
              )}
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
            </div>
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="mt-4 grid gap-4 border-t border-border/70 pt-4 md:grid-cols-[1fr_240px]">
            <ol className="relative space-y-0 border-l border-border/70 pl-4">
              {stages?.map((stage) => (
                <li key={stage.key} className="relative py-1.5">
                  <span
                    className={cn(
                      "absolute -left-[21px] top-[11px] h-1.5 w-1.5 rounded-full ring-2 ring-card",
                      DOT[stage.status] || DOT.queued,
                    )}
                  />
                  <div className="flex items-baseline justify-between gap-3">
                    <span
                      className={cn(
                        "text-[12px]",
                        stage.status === "queued" ? "text-muted-foreground/70" : "text-foreground",
                      )}
                    >
                      {stage.label}
                    </span>
                    <span className="num text-[10.5px] text-muted-foreground">
                      {stage.status === "done"
                        ? fmtMoney(perStage)
                        : stage.status === "running"
                          ? "in progress"
                          : stage.status === "failed"
                            ? "failed"
                            : "—"}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
            <div className="space-y-3">
              {error && (
                <p className="rounded-lg border border-[hsl(var(--status-failed)/0.25)] bg-[hsl(var(--status-failed)/0.06)] px-3 py-2 text-[11.5px] leading-relaxed text-[hsl(var(--status-failed))]">
                  {error}
                </p>
              )}
              <div className="rounded-lg border border-border/80 bg-white/[0.02] p-3">
                <p className="label-caps mb-1.5">Recorded</p>
                <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                  Stages run in order. A failure stops the run and keeps the spend already recorded.
                </p>
              </div>
              {href && (
                <Link
                  to={href}
                  className="inline-flex text-[11.5px] text-[hsl(var(--primary))] hover:underline"
                >
                  {hrefLabel}
                </Link>
              )}
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}