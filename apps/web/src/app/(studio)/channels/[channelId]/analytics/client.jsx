"use client";

import { Link, useParams } from "@/lib/nav";
import { ArrowLeft, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import StatTile from "@/components/studio/StatTile";
import { useStudio } from "@/lib/studio/StudioProvider";
import { channelPerformance, videoRevenue } from "@/lib/studio/analytics";
import { fmtCompact, fmtDate, fmtMoney, fmtPct, fmtWatchTime } from "@/lib/studio/format";
import { monthlyCap, monthlySpend, published } from "@/lib/studio/selectors";

function AnalyticsPage() {
  const { channelId } = useParams();
  const { state } = useStudio();
  const channel = state.channels.find((c) => c.id === channelId);

  if (!channel) {
    return (
      <EmptyState
        title="Channel not found"
        body="Pick another channel from the switcher."
        action={
          <Button asChild size="sm" variant="outline" className="h-8 text-[12.5px]">
            <Link to="/channels">Back to channels</Link>
          </Button>
        }
      />
    );
  }

  const days = (state.metrics?.[channel.id] || []).slice().reverse();
  const chart = days.map((d) => ({ ...d, label: fmtDate(d.date) }));
  const views = days.reduce((s, d) => s + d.views, 0);
  const watch = days.reduce((s, d) => s + d.watchSeconds, 0);
  const followers = days.reduce((s, d) => s + d.followers, 0);
  const spend = monthlySpend(state, channel.id);
  const cap = monthlyCap(state, channel.id);
  const live = published(state, channel.id);
  const insights = state.insights?.[channel.id] || [];
  const perf = channelPerformance(state, channel.id);
  const totalCost = live.reduce((s, p) => s + (p.cost || 0), 0);
  const firstDay = days[0]?.views || 0;
  const lastDay = days[days.length - 1]?.views || 0;
  const trendingUp = lastDay >= firstDay;

  const breakdown = [
    { label: "Visuals", share: 0.38 },
    { label: "Script", share: 0.28 },
    { label: "Narration", share: 0.22 },
    { label: "Render", share: 0.12 },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={channel.niche}
        title={`${channel.name} analytics`}
        description="What was published, how it travelled, and what the system changed because of it."
        actions={
          <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 text-[12.5px] text-muted-foreground">
            <Link to="/channels/$channelId/settings" params={{ channelId: channel.id }}>
              <ArrowLeft className="h-3.5 w-3.5" />
              Settings
            </Link>
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Views · 14 days" value={fmtCompact(views)} hint="Across every platform" />
        <StatTile label="Watch time" value={fmtWatchTime(watch)} hint="Total hours watched" />
        <StatTile label="Followers gained" value={fmtCompact(followers)} hint="Audience growth in the window" />
        <StatTile
          label="Spend this month"
          value={fmtMoney(spend, 0)}
          progress={cap ? (spend / cap) * 100 : 0}
          tone={cap && spend / cap > 0.8 ? "failed" : "primary"}
          hint={`${fmtMoney(cap, 0)} cap`}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Revenue · 14 days" value={fmtMoney(perf.revenue, 0)} tone="review" hint={`${fmtMoney(perf.rpm, 2)} RPM`} />
        <StatTile label="Net after spend" value={fmtMoney(perf.revenue - spend, 0)} tone={perf.revenue - spend >= 0 ? "primary" : "failed"} hint="Revenue minus production spend" />
        <StatTile label="Impressions" value={fmtCompact(perf.impressions)} hint="Times a thumbnail was shown" />
        <StatTile label="Click-through rate" value={fmtPct(perf.ctr, 1)} hint="Views ÷ impressions" />
      </div>

      <section className="panel p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Audience growth</h2>
            <p className="mt-1 text-[12px] text-muted-foreground">Daily views, last 14 days.</p>
          </div>
          <span
            className={
              trendingUp
                ? "inline-flex items-center gap-1.5 text-[11px] text-[hsl(var(--status-live))]"
                : "inline-flex items-center gap-1.5 text-[11px] text-[hsl(var(--status-failed))]"
            }
          >
            {trendingUp ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
            {trendingUp ? "Trending up" : "Trending down"}
          </span>
        </div>
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chart} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="viewsFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(248 78% 71%)" stopOpacity={0.32} />
                  <stop offset="100%" stopColor="hsl(248 78% 71%)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="hsl(220 12% 16%)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "hsl(220 9% 58%)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                interval={2}
              />
              <YAxis
                tick={{ fill: "hsl(220 9% 58%)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => fmtCompact(v)}
              />
              <Tooltip
                contentStyle={{
                  background: "#14161a",
                  border: "1px solid hsl(220 12% 22%)",
                  borderRadius: 10,
                  fontSize: 12,
                  color: "hsl(220 16% 93%)",
                }}
                labelStyle={{ color: "hsl(220 9% 62%)", fontSize: 11 }}
                formatter={(value) => [fmtCompact(value), "views"]}
              />
              <Area
                type="monotone"
                dataKey="views"
                stroke="hsl(248 78% 71%)"
                strokeWidth={1.75}
                fill="url(#viewsFill)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section className="panel overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Published</h2>
            <span className="num text-[11px] text-muted-foreground">{live.length}</span>
          </div>
          <div className="divide-y divide-border/70 border-t border-border/70">
            {live.length === 0 && (
              <p className="px-5 py-8 text-center text-[12.5px] text-muted-foreground">
                Nothing published in this channel yet.
              </p>
            )}
            {live.map((production) => (
              <div key={production.id} className="px-5 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="line-clamp-1 text-[12.5px] font-medium text-foreground">{production.title}</p>
                  <span className="num shrink-0 text-[10.5px] text-muted-foreground">
                    {fmtDate(production.publishedAt)}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  <span className="num">{fmtCompact(production.stats?.views || 0)} views</span>
                  <span className="num">{fmtWatchTime((production.stats?.watchHours || 0) * 3600)} watch</span>
                  <span className="num">{fmtPct(production.stats?.ctr || 0, 1)} CTR</span>
                  <span className="num">{fmtCompact(production.stats?.likes || 0)} likes</span>
                  <span className="num text-[hsl(var(--status-live))]">
                    {fmtMoney(videoRevenue(production, perf.rpm), 2)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="space-y-6">
          <section className="panel p-5">
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">What the system learned</h2>
            <ul className="mt-4 space-y-4">
              {insights.length === 0 && (
                <li className="text-[12.5px] text-muted-foreground">
                  Not enough published work to draw a conclusion yet.
                </li>
              )}
              {insights.map((insight) => (
                <li key={insight.title}>
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-[12.5px] font-medium text-foreground">{insight.title}</p>
                    <span className="shrink-0 rounded-full border border-[hsl(var(--status-live)/0.25)] bg-[hsl(var(--status-live)/0.08)] px-2 py-0.5 text-[10.5px] text-[hsl(var(--status-live))]">
                      {insight.metric}
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">{insight.detail}</p>
                </li>
              ))}
            </ul>
            <p className="mt-4 flex items-center gap-1.5 border-t border-border/70 pt-3 text-[11px] text-muted-foreground">
              <Sparkles className="h-3 w-3" />
              Insights feed the next script brief.
            </p>
          </section>

          <section className="panel p-5">
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Where the money went</h2>
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              {fmtMoney(totalCost)} across {live.length} published production{live.length === 1 ? "" : "s"}.
            </p>
            <div className="mt-4 space-y-3">
              {breakdown.map((row) => (
                <div key={row.label}>
                  <div className="flex items-baseline justify-between text-[11.5px]">
                    <span className="text-muted-foreground">{row.label}</span>
                    <span className="num text-foreground">{fmtMoney(totalCost * row.share)}</span>
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full bg-[hsl(var(--primary)/0.7)]"
                      style={{ width: `${row.share * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
export default AnalyticsPage;
