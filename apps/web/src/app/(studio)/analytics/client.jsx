"use client";

import { Link } from "@/lib/nav";
import { ArrowUpRight, DollarSign, Sparkles } from "lucide-react";
import ChannelProgressTable from "@/components/studio/analytics/ChannelProgressTable";
import ViewsChart from "@/components/studio/analytics/ViewsChart";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import StatTile from "@/components/studio/StatTile";
import { useStudio } from "@/lib/studio/StudioProvider";
import { rpmFor, scopePerformance, videoRevenue } from "@/lib/studio/analytics";
import { fmtCompact, fmtDate, fmtMoney, fmtPct, fmtWatchTime } from "@/lib/studio/format";
import { pendingReview, published } from "@/lib/studio/selectors";

function AnalyticsPage() {
  const { state, activeChannelId } = useStudio();
  const channels =
    activeChannelId === "all" ? state.channels : state.channels.filter((c) => c.id === activeChannelId);
  const scoped = activeChannelId !== "all";
  const scopeName = scoped ? channels[0]?.name : "All channels";

  if (channels.length === 0) {
    return (
      <div className="space-y-8">
        <PageHeader eyebrow="Progress" title="Analytics" description="No channel to measure yet." />
        <EmptyState title="No channels to measure" body="Create a channel and publish something, then progress appears here." />
      </div>
    );
  }

  const perf = scopePerformance(state, channels);

  const rows = perf.parts.map((part) => ({
    channel: part.channel,
    views: part.views,
    followers: part.subscribers,
    live: published(state, part.channel.id).length,
    spend: part.spend,
    cap: Number(part.channel.monthlyBudgetCap) || 0,
    pending: pendingReview(state, part.channel.id).length,
  }));

  const totals = rows.reduce(
    (acc, row) => ({
      views: acc.views + row.views,
      followers: acc.followers + row.followers,
      live: acc.live + row.live,
      spend: acc.spend + row.spend,
      cap: acc.cap + row.cap,
      pending: acc.pending + row.pending,
    }),
    { views: 0, followers: 0, live: 0, spend: 0, cap: 0, pending: 0 },
  );

  const byDate = new Map();
  perf.parts.forEach((part) => {
    part.series.forEach((day) => {
      const row = byDate.get(day.date) || { date: day.date, label: fmtDate(day.date) };
      row[part.channel.id] = day.views;
      byDate.set(day.date, row);
    });
  });
  const chartData = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));

  const revenueRows = perf.parts
    .map((part) => ({ channel: part.channel, revenue: part.revenue, rpm: part.rpm }))
    .sort((a, b) => b.revenue - a.revenue);
  const topRevenue = Math.max(1, ...revenueRows.map((row) => row.revenue));

  const topVideos = channels
    .flatMap((channel) =>
      published(state, channel.id).map((production) => ({
        production,
        channel,
        revenue: videoRevenue(production, rpmFor(channel)),
      })),
    )
    .sort((a, b) => (b.production.stats?.views || 0) - (a.production.stats?.views || 0))
    .slice(0, 5);

  const insights = channels.flatMap((channel) =>
    (state.insights?.[channel.id] || []).map((insight) => ({ ...insight, channel: channel.name })),
  );

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Progress & money"
        title="Analytics"
        description={
          scoped
            ? `Audience, watch time and income for ${scopeName}. Switch back to All channels to compare the whole studio.`
            : "What every channel earned and how it travelled, with the studio totals underneath."
        }
        actions={
          scoped ? (
            <Link
              to="/channels/$channelId/analytics"
              params={{ channelId: channels[0].id }}
              className="inline-flex items-center gap-1 text-[12px] text-[hsl(var(--primary))] hover:underline"
            >
              Full channel report
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Views · 14 days"
          value={fmtCompact(perf.views)}
          hint={`${channels.length} channel${channels.length === 1 ? "" : "s"} in scope`}
        />
        <StatTile label="Watch time" value={fmtWatchTime(perf.watchSeconds)} hint="Total time watched" />
        <StatTile label="Subscribers gained" value={fmtCompact(perf.subscribers)} hint="Audience growth in the window" />
        <StatTile
          label="Revenue · 14 days"
          value={fmtMoney(perf.revenue, 0)}
          tone="review"
          hint={`${fmtMoney(perf.rpm, 2)} RPM blended`}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Impressions" value={fmtCompact(perf.impressions)} hint="Times a thumbnail was shown" />
        <StatTile label="Click-through rate" value={fmtPct(perf.ctr, 1)} hint="Views ÷ impressions" />
        <StatTile
          label="Spend this month"
          value={fmtMoney(perf.spend, 0)}
          progress={totals.cap ? (totals.spend / totals.cap) * 100 : 0}
          tone={totals.cap && totals.spend / totals.cap > 0.8 ? "failed" : "primary"}
          hint={`${fmtMoney(totals.cap, 0)} combined cap`}
        />
        <StatTile
          label="Net after spend"
          value={fmtMoney(perf.net, 0)}
          tone={perf.net >= 0 ? "primary" : "failed"}
          hint={perf.net >= 0 ? "Revenue minus production spend" : "Spending more than it earns"}
        />
      </div>

      <section className="panel p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
              {scoped ? `${scopeName} views` : "Views by channel"}
            </h2>
            <p className="mt-1 text-[12px] text-muted-foreground">Daily views, last 14 days.</p>
          </div>
          <span className="num text-[11px] text-muted-foreground">{fmtCompact(perf.views)} total</span>
        </div>
        <ViewsChart data={chartData} channels={channels} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <section className="panel p-5">
          <div className="flex items-center gap-2">
            <DollarSign className="h-3.5 w-3.5 text-muted-foreground" />
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Revenue by channel</h2>
          </div>
          <p className="mt-1 text-[12px] text-muted-foreground">Estimated from views × RPM for each niche.</p>
          <div className="mt-4 space-y-3.5">
            {revenueRows.map((row) => (
              <div key={row.channel.id}>
                <div className="flex items-baseline justify-between gap-3 text-[12px]">
                  <span className="truncate text-foreground">{row.channel.name}</span>
                  <span className="num shrink-0 text-muted-foreground">
                    <span className="text-foreground">{fmtMoney(row.revenue, 2)}</span> · {fmtMoney(row.rpm, 2)} RPM
                  </span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full bg-[hsl(var(--status-live)/0.75)]"
                    style={{ width: `${Math.max(2, (row.revenue / topRevenue) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 flex items-baseline justify-between border-t border-border/70 pt-3 text-[12px]">
            <span className="text-muted-foreground">Studio total</span>
            <span className="num text-foreground">{fmtMoney(perf.revenue, 2)}</span>
          </div>
        </section>

        <section className="panel overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Top videos by revenue</h2>
            <span className="num text-[11px] text-muted-foreground">{topVideos.length}</span>
          </div>
          <div className="divide-y divide-border/60 border-t border-border/70">
            {topVideos.length === 0 && (
              <p className="px-5 py-8 text-center text-[12.5px] text-muted-foreground">
                Nothing published in this scope yet.
              </p>
            )}
            {topVideos.map(({ production, channel, revenue }) => (
              <div key={production.id} className="flex items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="line-clamp-1 text-[12.5px] font-medium text-foreground">{production.title}</p>
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {channel.name} · {fmtCompact(production.stats?.views || 0)} views ·{" "}
                    {fmtPct(production.stats?.ctr || 0, 1)} CTR
                  </p>
                </div>
                <span className="num shrink-0 text-[12.5px] text-[hsl(var(--status-live))]">
                  {fmtMoney(revenue, 2)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section>
        <div className="mb-3">
          <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Channel progress</h2>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {scoped ? "This channel's own totals." : "Every channel with its own totals, and the studio total on the last row."}
          </p>
        </div>
        <ChannelProgressTable rows={rows} totals={totals} />
      </section>

      <section className="panel p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-muted-foreground" />
          <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">What the system learned</h2>
        </div>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">
          {insights.length === 0 && (
            <li className="text-[12.5px] text-muted-foreground">
              Not enough published work to draw a conclusion yet.
            </li>
          )}
          {insights.map((insight) => (
            <li key={`${insight.channel}-${insight.title}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[12.5px] font-medium text-foreground">{insight.title}</p>
                  <p className="mt-0.5 text-[10.5px] uppercase tracking-wider text-muted-foreground">
                    {insight.channel}
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-[hsl(var(--status-live)/0.25)] bg-[hsl(var(--status-live)/0.08)] px-2 py-0.5 text-[10.5px] text-[hsl(var(--status-live))]">
                  {insight.metric}
                </span>
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">{insight.detail}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
export default AnalyticsPage;
