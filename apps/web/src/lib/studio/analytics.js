import { monthlySpend } from "@/lib/studio/selectors";

// Revenue is derived from the metrics layer the same way YouTube Studio
// reports it: views ÷ 1,000 × RPM. Keeping the derivation here means the
// mock data and the real analytics payload produce the same numbers.
const RPM_BY_NICHE = {
  "Education & how-tos": 3.4,
  "News & commentary": 5.2,
  Entertainment: 2.2,
  "Business & product": 8.1,
  "Health & fitness": 3.9,
  Finance: 9.4,
  Travel: 2.8,
  Everything: 3.6,
};

export function rpmFor(channel) {
  return Number(channel?.rpm) || RPM_BY_NICHE[channel?.niche] || 3.2;
}

export function videoRevenue(production, rpm) {
  const views = Number(production?.stats?.views) || 0;
  return (views / 1000) * rpm;
}

export function channelPerformance(state, channelId) {
  const channel = state.channels.find((c) => c.id === channelId) || null;
  const rpm = rpmFor(channel);

  const series = (state.metrics?.[channelId] || [])
    .map((day, i) => {
      const ctr = 0.045 + (i % 5) * 0.012;
      return {
        date: day.date,
        views: day.views,
        watchSeconds: day.watchSeconds,
        subscribers: day.followers,
        impressions: Math.round(day.views / ctr),
        ctr,
        revenue: (day.views / 1000) * rpm,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const totals = series.reduce(
    (acc, day) => ({
      views: acc.views + day.views,
      watchSeconds: acc.watchSeconds + day.watchSeconds,
      subscribers: acc.subscribers + day.subscribers,
      impressions: acc.impressions + day.impressions,
      revenue: acc.revenue + day.revenue,
    }),
    { views: 0, watchSeconds: 0, subscribers: 0, impressions: 0, revenue: 0 },
  );

  return {
    channel,
    rpm,
    series,
    ...totals,
    ctr: totals.impressions ? totals.views / totals.impressions : 0,
    spend: monthlySpend(state, channelId),
  };
}

export function scopePerformance(state, channels) {
  const parts = channels.map((channel) => channelPerformance(state, channel.id));
  const byDate = new Map();

  parts.forEach((part) => {
    part.series.forEach((day) => {
      const row = byDate.get(day.date) || {
        date: day.date,
        views: 0,
        watchSeconds: 0,
        subscribers: 0,
        impressions: 0,
        revenue: 0,
      };
      row.views += day.views;
      row.watchSeconds += day.watchSeconds;
      row.subscribers += day.subscribers;
      row.impressions += day.impressions;
      row.revenue += day.revenue;
      byDate.set(day.date, row);
    });
  });

  const series = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const totals = parts.reduce(
    (acc, part) => ({
      views: acc.views + part.views,
      watchSeconds: acc.watchSeconds + part.watchSeconds,
      subscribers: acc.subscribers + part.subscribers,
      impressions: acc.impressions + part.impressions,
      revenue: acc.revenue + part.revenue,
      spend: acc.spend + part.spend,
    }),
    { views: 0, watchSeconds: 0, subscribers: 0, impressions: 0, revenue: 0, spend: 0 },
  );

  return {
    parts,
    series,
    ...totals,
    ctr: totals.impressions ? totals.views / totals.impressions : 0,
    rpm: totals.views ? (totals.revenue / totals.views) * 1000 : 0,
    net: totals.revenue - totals.spend,
  };
}