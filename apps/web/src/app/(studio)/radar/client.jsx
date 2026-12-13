"use client";

import { Check, Plus, Radar } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import StatTile from "@/components/studio/StatTile";
import { useStudio } from "@/lib/studio/StudioProvider";
import { fmtCompact, fmtDate } from "@/lib/studio/format";
import { channelOf } from "@/lib/studio/selectors";

function RadarPage() {
  const { state, activeChannelId, addIdea } = useStudio();
  const outliers = (state.outliers || [])
    .filter((o) => activeChannelId === "all" || o.channelId === activeChannelId)
    .sort((a, b) => b.multiple - a.multiple);
  const ideas = state.ideas || [];
  const best = outliers[0]?.multiple || 0;

  const alreadyAdded = (outlier) => ideas.some((idea) => idea.title === outlier.title);

  const add = (outlier) => {
    addIdea({
      channelId: outlier.channelId,
      title: outlier.title,
      angle: `${outlier.multiple}× ${outlier.channel}'s median views`,
      source: "Outlier radar",
      score: Math.min(0.99, Number((outlier.multiple / 5).toFixed(2))),
    });
    toast.success("Added to the backlog", { description: outlier.title });
  };

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Opportunity"
        title="Outlier radar"
        description="Competitor videos running far above their channel's own median. These are the formats the audience already proved."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label="Outliers spotted" value={outliers.length} hint="In the last 30 days" />
        <StatTile label="Best multiple" value={`${best.toFixed(1)}×`} tone="review" hint="Against channel median" />
        <StatTile
          label="Waiting in backlog"
          value={ideas.filter((i) => activeChannelId === "all" || i.channelId === activeChannelId).length}
          hint="Ideas not yet produced"
        />
      </div>

      {outliers.length === 0 ? (
        <EmptyState
          icon={Radar}
          title="No outliers in this scope"
          body="Once a channel has competitors configured, the radar fills with videos running above their median."
        />
      ) : (
        <section className="panel divide-y divide-border/60">
          {outliers.map((outlier) => {
            const added = alreadyAdded(outlier);
            return (
              <div key={outlier.id} className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_auto] sm:px-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[13px] font-medium text-foreground">{outlier.title}</h3>
                    <span className="num rounded-full bg-[hsl(var(--status-review)/0.14)] px-2 py-0.5 text-[10px] font-medium text-[hsl(var(--status-review))]">
                      {outlier.multiple.toFixed(1)}× median
                    </span>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="text-foreground/80">{outlier.channel}</span>
                    <span className="text-border">·</span>
                    <span className="num">{fmtCompact(outlier.views)} views</span>
                    <span className="text-border">·</span>
                    <span className="num">median {fmtCompact(outlier.medianViews)}</span>
                    <span className="text-border">·</span>
                    <span>{fmtDate(outlier.publishedAt)}</span>
                    <span className="text-border">·</span>
                    <span>for {channelOf(state, outlier.channelId)?.name}</span>
                  </p>
                </div>
                <div className="flex items-start">
                  {added ? (
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-[hsl(var(--status-live))]">
                      <Check className="h-3.5 w-3.5" />
                      In backlog
                    </span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 text-[11.5px]"
                      onClick={() => add(outlier)}
                    >
                      <Plus className="h-3 w-3" />
                      Add to ideas
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
export default RadarPage;
