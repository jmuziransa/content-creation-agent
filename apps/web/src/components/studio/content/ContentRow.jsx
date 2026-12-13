"use client";

import { Link } from "@/lib/nav";
import { ArrowUpRight } from "lucide-react";
import StatusPill from "@/components/studio/StatusPill";
import { videoRevenue } from "@/lib/studio/analytics";
import { fmtCompact, fmtDate, fmtMoney } from "@/lib/studio/format";
import { modeOf } from "@/lib/studio/selectors";

export default function ContentRow({ production, channel, rpm, onOpen }) {
  const revenue = videoRevenue(production, rpm);
  const when = production.publishedAt
    ? `Live ${fmtDate(production.publishedAt)}`
    : production.scheduledFor
      ? `Scheduled ${fmtDate(production.scheduledFor)}`
      : `Created ${fmtDate(production.createdAt)}`;

  return (
    <article
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen?.();
        }
      }}
      role="button"
      tabIndex={0}
      className="grid cursor-pointer gap-4 px-4 py-4 transition-colors hover:bg-white/[0.03] focus-visible:bg-white/[0.03] focus-visible:outline-none sm:grid-cols-[56px_1fr_auto] sm:px-5"
    >
      <div
        className="relative h-14 w-14 overflow-hidden rounded-lg border border-border/70"
        style={{ background: `hsl(${production.thumbnailHue ?? 250} 34% 18%)` }}
      >
        <span className="absolute inset-x-1 bottom-1 rounded bg-black/40 px-1 text-center text-[9px] uppercase tracking-wider text-white/80">
          {production.format === "long" ? "16:9" : "9:16"}
        </span>
      </div>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[13.5px] font-medium text-foreground">{production.title}</h3>
          <StatusPill status={production.status} dot={false} className="px-1.5 py-0 text-[10px]" />
        </div>
        <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">
          {production.packaging?.description || production.hook || "No description yet."}
        </p>
        {(production.packaging?.hashtags || []).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(production.packaging.hashtags || []).slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="rounded border border-border/70 bg-white/[0.02] px-1.5 py-0.5 text-[10px] text-muted-foreground"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <span className="text-foreground/80">{channel?.name || "—"}</span>
          <span className="text-border">·</span>
          <span>{modeOf(production.modeId)}</span>
          <span className="text-border">·</span>
          <span>{when}</span>
        </p>
      </div>

      <div className="flex items-start gap-4 sm:flex-col sm:items-end sm:gap-1.5">
        {production.stats ? (
          <div className="text-right">
            <p className="num text-[12.5px] text-foreground">{fmtCompact(production.stats.views)} views</p>
            <p className="num text-[11px] text-muted-foreground">{fmtMoney(revenue, 2)}</p>
          </div>
        ) : (
          <span className="text-[11px] text-muted-foreground">Not published</span>
        )}
        {production.status === "needs_review" ? (
          <Link
            to="/review"
            search={{ production: production.id }}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-[11.5px] text-[hsl(var(--primary))] hover:underline"
          >
            Review
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        ) : (
          <span className="text-[11px] text-muted-foreground">Details →</span>
        )}
      </div>
    </article>
  );
}