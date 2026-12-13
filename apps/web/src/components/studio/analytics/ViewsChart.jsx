"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmtCompact } from "@/lib/studio/format";

export const SERIES_COLORS = [
  "hsl(248 78% 71%)",
  "hsl(168 55% 52%)",
  "hsl(38 92% 62%)",
  "hsl(205 88% 64%)",
  "hsl(330 70% 66%)",
  "hsl(152 52% 52%)",
];

const TOOLTIP = {
  contentStyle: {
    background: "#14161a",
    border: "1px solid hsl(220 12% 22%)",
    borderRadius: 10,
    fontSize: 12,
    color: "hsl(220 16% 93%)",
  },
  labelStyle: { color: "hsl(220 9% 62%)", fontSize: 11 },
};

export default function ViewsChart({ data, channels }) {
  const multi = channels.length > 1;

  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        {multi ? (
          <LineChart data={data} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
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
            <Tooltip {...TOOLTIP} formatter={(value, name) => [fmtCompact(value), name]} />
            <Legend
              verticalAlign="top"
              align="right"
              iconType="circle"
              iconSize={6}
              wrapperStyle={{ fontSize: 11, color: "hsl(220 9% 62%)", paddingBottom: 8 }}
            />
            {channels.map((channel, i) => (
              <Line
                key={channel.id}
                type="monotone"
                dataKey={channel.id}
                name={channel.name}
                stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
                strokeWidth={1.6}
                dot={false}
              />
            ))}
          </LineChart>
        ) : (
          <AreaChart data={data} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
            <defs>
              <linearGradient id="scopeViews" x1="0" y1="0" x2="0" y2="1">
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
            <Tooltip {...TOOLTIP} formatter={(value) => [fmtCompact(value), "views"]} />
            <Area
              type="monotone"
              dataKey={channels[0]?.id || "views"}
              name={channels[0]?.name || "Views"}
              stroke="hsl(248 78% 71%)"
              strokeWidth={1.75}
              fill="url(#scopeViews)"
            />
          </AreaChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}