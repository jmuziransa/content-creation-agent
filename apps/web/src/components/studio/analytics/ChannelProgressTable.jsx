"use client";

import { Link } from "@/lib/nav";
import { ArrowUpRight } from "lucide-react";
import { fmtCompact, fmtMoney } from "@/lib/studio/format";
import { modeOf } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

export default function ChannelProgressTable({ rows, totals }) {
  return (
    <div className="panel overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="border-b border-border/70">
              {["Channel", "Mode", "Published", "Views · 14d", "Followers", "Spend", "Review"].map((head) => (
                <th
                  key={head}
                  className={cn(
                    "px-4 py-2.5 text-[10.5px] font-medium uppercase tracking-[0.12em] text-muted-foreground",
                    head === "Channel" || head === "Mode" ? "text-left" : "text-right",
                  )}
                >
                  {head}
                </th>
              ))}
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {rows.map((row) => (
              <tr key={row.channel.id} className="transition-colors hover:bg-white/[0.02]">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 rounded-full",
                        row.channel.status === "paused"
                          ? "bg-[hsl(220_9%_45%)]"
                          : "bg-[hsl(var(--status-live))]",
                      )}
                    />
                    <span className="truncate text-[12.5px] font-medium text-foreground">{row.channel.name}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">{row.channel.niche}</p>
                </td>
                <td className="px-4 py-3 text-[11.5px] text-muted-foreground">{modeOf(row.channel.modeId)}</td>
                <td className="num px-4 py-3 text-right text-[12.5px] text-foreground">{row.live}</td>
                <td className="num px-4 py-3 text-right text-[12.5px] text-foreground">{fmtCompact(row.views)}</td>
                <td className="num px-4 py-3 text-right text-[12.5px] text-foreground">{fmtCompact(row.followers)}</td>
                <td className="px-4 py-3">
                  <div className="ml-auto w-24">
                    <div className="flex items-baseline justify-end gap-1 text-[11px] text-muted-foreground">
                      <span className="num text-foreground">{fmtMoney(row.spend, 0)}</span>
                      <span className="num">/ {fmtMoney(row.cap, 0)}</span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className={cn(
                          "h-full rounded-full",
                          row.cap && row.spend / row.cap > 0.8
                            ? "bg-[hsl(var(--status-failed))]"
                            : "bg-[hsl(var(--primary)/0.7)]",
                        )}
                        style={{ width: `${row.cap ? Math.max(2, Math.min(100, (row.spend / row.cap) * 100)) : 2}%` }}
                      />
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-right">
                  {row.pending > 0 ? (
                    <span className="num inline-flex rounded-full bg-[hsl(var(--status-review)/0.14)] px-1.5 py-0.5 text-[10.5px] font-medium text-[hsl(var(--status-review))]">
                      {row.pending}
                    </span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <Link
                    to="/channels/$channelId/analytics"
                    params={{ channelId: row.channel.id }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
                    aria-label={`Open ${row.channel.name} analytics`}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && (
          <tfoot>
            <tr className="border-t border-border/80 bg-white/[0.02]">
              <td className="px-4 py-3 text-[12px] font-medium text-foreground">All channels</td>
              <td className="px-4 py-3 text-[11px] text-muted-foreground">{rows.length} channels</td>
              <td className="num px-4 py-3 text-right text-[12.5px] text-foreground">{totals.live}</td>
              <td className="num px-4 py-3 text-right text-[12.5px] text-foreground">{fmtCompact(totals.views)}</td>
              <td className="num px-4 py-3 text-right text-[12.5px] text-foreground">{fmtCompact(totals.followers)}</td>
              <td className="num px-4 py-3 text-right text-[12.5px] text-foreground">
                {fmtMoney(totals.spend, 0)} / {fmtMoney(totals.cap, 0)}
              </td>
              <td className="num px-4 py-3 text-right text-[12.5px] text-foreground">{totals.pending}</td>
              <td />
            </tr>
          </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}