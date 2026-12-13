"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ProvenanceBlock from "@/components/studio/ProvenanceBlock";
import QAChecks from "@/components/studio/QAChecks";
import StatusPill from "@/components/studio/StatusPill";
import { videoRevenue } from "@/lib/studio/analytics";
import { fmtCompact, fmtDateTime, fmtDuration, fmtMoney, fmtPct, fmtWatchTime } from "@/lib/studio/format";
import { modeOf } from "@/lib/studio/selectors";

export default function ContentDetail({ production, channel, rpm, onClose }) {
  if (!production) return null;

  const stats = production.stats;
  const revenue = videoRevenue(production, rpm);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="pr-6 text-[17px] leading-snug">{production.title}</DialogTitle>
          <DialogDescription className="text-[11.5px]">
            {channel?.name} · {modeOf(production.modeId)} · {production.format === "long" ? "Long-form 16:9" : "Short 9:16"} ·{" "}
            {fmtDuration(production.durationSeconds)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={production.status} />
          <span className="text-[11px] text-muted-foreground">
            {production.publishedAt
              ? `Published ${fmtDateTime(production.publishedAt)}`
              : production.scheduledFor
                ? `Scheduled ${fmtDateTime(production.scheduledFor)}`
                : `Created ${fmtDateTime(production.createdAt)}`}
          </span>
        </div>

        <div className="mt-1 space-y-5">
          <div>
            <p className="label-caps mb-1.5">Description</p>
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">
              {production.packaging?.description || production.hook || "No description recorded."}
            </p>
          </div>

          {(production.packaging?.hashtags || []).length > 0 && (
            <div>
              <p className="label-caps mb-1.5">Tags</p>
              <div className="flex flex-wrap gap-1.5">
                {production.packaging.hashtags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded border border-border/70 bg-white/[0.02] px-1.5 py-0.5 text-[10.5px] text-muted-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {production.packaging?.thumbnailConcept && (
            <div>
              <p className="label-caps mb-1.5">Thumbnail concept</p>
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                {production.packaging.thumbnailConcept}
              </p>
            </div>
          )}

          <div>
            <p className="label-caps mb-2">Performance</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Views", value: stats ? fmtCompact(stats.views) : "—" },
                { label: "Watch time", value: stats ? fmtWatchTime((stats.watchHours || 0) * 3600) : "—" },
                { label: "CTR", value: stats ? fmtPct(stats.ctr || 0, 1) : "—" },
                { label: "Revenue", value: stats ? fmtMoney(revenue, 2) : "—" },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border border-border/70 bg-white/[0.015] px-3 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{item.label}</p>
                  <p className="num mt-1 text-[13px] text-foreground">{item.value}</p>
                </div>
              ))}
            </div>
          </div>

          {production.quality?.checks?.length > 0 && (
            <QAChecks checks={production.quality.checks} score={production.quality.score} />
          )}

          <ProvenanceBlock production={production} />

          {production.targets?.length > 0 && (
            <div>
              <p className="label-caps mb-2">Targets</p>
              <ul className="space-y-1.5">
                {production.targets.map((target) => (
                  <li key={target.platform} className="flex items-center justify-between gap-3 text-[12px]">
                    <span className="capitalize text-foreground">{target.platform}</span>
                    <span className="text-[11px] text-muted-foreground">{target.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {production.reviewNotes && (
            <div className="rounded-lg border border-[hsl(var(--status-review)/0.25)] bg-[hsl(var(--status-review)/0.05)] px-3 py-2.5">
              <p className="label-caps mb-1">Review notes</p>
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">{production.reviewNotes}</p>
            </div>
          )}

          {production.error && (
            <div className="rounded-lg border border-[hsl(var(--status-failed)/0.25)] bg-[hsl(var(--status-failed)/0.05)] px-3 py-2.5">
              <p className="label-caps mb-1">Error</p>
              <p className="text-[11.5px] leading-relaxed text-[hsl(var(--status-failed))]">{production.error}</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}