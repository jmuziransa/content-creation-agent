"use client";

import { ArrowUpRight, Check, Clock3, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtDuration, fmtMoney } from "@/lib/studio/format";
import { modeOf } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

export default function ProductionCard({ production, channel, onApprove, onOpen }) {
  const score = Math.round((production.quality?.score || 0) * 100);
  return (
    <article className="group panel flex flex-col overflow-hidden transition-colors duration-200 hover:border-white/[0.14]">
      <div
        className="relative h-32 overflow-hidden"
        style={{
          backgroundImage: `linear-gradient(135deg, hsl(${production.thumbnailHue} 48% 24%), hsl(${
            production.thumbnailHue + 38
          } 40% 9%))`,
        }}
      >
        <div className="grain absolute inset-0 opacity-60" />
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/55 to-transparent" />
        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <span className="rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[10.5px] font-medium uppercase tracking-wider text-white/80 backdrop-blur">
            {production.format === "long" ? "Long" : "Short"}
          </span>
          {production.provenance?.source === "clip" && (
            <span className="rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[10.5px] font-medium text-white/80 backdrop-blur">
              Clip
            </span>
          )}
        </div>
        <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[10.5px] text-white/80 backdrop-blur num">
          <Clock3 className="h-3 w-3" />
          {fmtDuration(production.durationSeconds)}
        </span>
        <div className="absolute bottom-3 left-3 flex items-center gap-2 text-[11px] text-white/70">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-black/30 backdrop-blur">
            <Play className="h-2.5 w-2.5 fill-current" />
          </span>
          {channel?.name}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h3 className="font-heading text-[15px] font-medium leading-snug tracking-[-0.01em] text-foreground">
          {production.title}
        </h3>
        <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">
          {production.hook || production.packaging?.description || "—"}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                score >= 85
                  ? "bg-[hsl(var(--status-live))]"
                  : score >= 70
                    ? "bg-[hsl(var(--status-review))]"
                    : "bg-[hsl(var(--status-failed))]",
              )}
            />
            QA {score}
          </span>
          <span className="text-border">·</span>
          <span>{modeOf(production.modeId)}</span>
          <span className="text-border">·</span>
          <span className="num">{fmtMoney(production.cost)}</span>
        </div>

        <div className="mt-4 flex items-center gap-2 border-t border-border/70 pt-3">
          <Button size="sm" className="h-8 gap-1.5 text-[12.5px]" onClick={() => onApprove(production.id)}>
            <Check className="h-3.5 w-3.5" />
            Approve
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 gap-1 text-[12.5px] text-muted-foreground hover:text-foreground"
            onClick={() => onOpen(production.id)}
          >
            Review
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </article>
  );
}