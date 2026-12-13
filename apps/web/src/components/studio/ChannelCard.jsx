"use client";

import { Link } from "@/lib/nav";
import { ArrowUpRight, BarChart3, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import StatusPill from "@/components/studio/StatusPill";
import { fmtMoney } from "@/lib/studio/format";
import { modeOf, monthlySpend, pendingReview } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

export default function ChannelCard({ channel, state, onActivate }) {
  const pending = pendingReview(state, channel.id).length;
  const spend = monthlySpend(state, channel.id);
  const cap = Number(channel.monthlyBudgetCap) || 0;
  const ratio = cap ? Math.min(100, (spend / cap) * 100) : 0;
  const weekly = channel.formats?.reduce((sum, f) => sum + Number(f.videosPerWeek || 0), 0) || 0;

  return (
    <article className="panel flex flex-col p-4 transition-colors duration-200 hover:border-white/[0.14]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate font-heading text-[15px] font-medium tracking-[-0.01em] text-foreground">
              {channel.name}
            </h3>
            <StatusPill status={channel.status} dot={false} className="px-1.5 py-0 text-[10px]" />
          </div>
          <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
            {channel.niche} · {modeOf(channel.modeId)}
          </p>
        </div>
        {pending > 0 && (
          <span className="num shrink-0 rounded-full bg-[hsl(var(--status-review)/0.14)] px-2 py-0.5 text-[10.5px] font-medium text-[hsl(var(--status-review))]">
            {pending} to review
          </span>
        )}
      </div>

      <p className="mt-2.5 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">
        {channel.description}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
        <span className="num">≈ {weekly}/week</span>
        <span className="text-border">·</span>
        <span>{channel.formats?.length || 0} format{(channel.formats?.length || 0) === 1 ? "" : "s"}</span>
        <span className="text-border">·</span>
        <span>{channel.gates?.approvalRequired ? "Review gate on" : "Auto-publish"}</span>
        {channel.dryRun && (
          <>
            <span className="text-border">·</span>
            <span className="text-[hsl(var(--status-review))]">Dry run</span>
          </>
        )}
      </div>

      <div className="mt-3">
        <div className="flex items-baseline justify-between text-[10.5px] text-muted-foreground">
          <span>Spend this month</span>
          <span className="num">
            {fmtMoney(spend, 0)} / {fmtMoney(cap, 0)}
          </span>
        </div>
        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-500",
              ratio > 80 ? "bg-[hsl(var(--status-failed))]" : "bg-[hsl(var(--primary))]",
            )}
            style={{ width: `${Math.max(2, ratio)}%` }}
          />
        </div>
      </div>

      <div className="mt-4 flex items-center gap-2 border-t border-border/70 pt-3">
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="h-8 gap-1.5 px-2 text-[12px] text-muted-foreground hover:text-foreground"
        >
          <Link to="/channels/$channelId/settings" params={{ channelId: channel.id }} onClick={() => onActivate(channel.id)}>
            <Settings2 className="h-3.5 w-3.5" />
            Settings
          </Link>
        </Button>
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="h-8 gap-1.5 px-2 text-[12px] text-muted-foreground hover:text-foreground"
        >
          <Link to="/channels/$channelId/analytics" params={{ channelId: channel.id }} onClick={() => onActivate(channel.id)}>
            <BarChart3 className="h-3.5 w-3.5" />
            Analytics
          </Link>
        </Button>
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="ml-auto h-8 gap-1 px-2 text-[12px] text-[hsl(var(--primary))] hover:bg-[hsl(var(--primary)/0.08)]"
        >
          <Link to="/review" onClick={() => onActivate(channel.id)}>
            Review
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>
    </article>
  );
}