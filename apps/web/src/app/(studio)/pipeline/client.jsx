"use client";

import { useState } from "react";
import { Link } from "@/lib/nav";
import { AlertTriangle, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/studio/PageHeader";
import PipelineRow from "@/components/studio/PipelineRow";
import StatTile from "@/components/studio/StatTile";
import { useStudio } from "@/lib/studio/StudioProvider";
import { fmtDateTime, fmtMoney } from "@/lib/studio/format";
import { channelOf, failures, inScope, pendingReview, published } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "needs_review", label: "Review needed" },
  { id: "publishing", label: "Publishing" },
  { id: "published", label: "Live" },
  { id: "failed", label: "Failed" },
];

const LEGEND = [
  { label: "Done", dot: "bg-[hsl(var(--status-live))]" },
  { label: "Running", dot: "bg-[hsl(var(--status-publishing))] anim-pulse" },
  { label: "Queued", dot: "bg-white/20" },
  { label: "Failed", dot: "bg-[hsl(var(--status-failed))]" },
];

function matchesFilter(production, filter) {
  if (filter === "all") return true;
  if (filter === "publishing") return ["publish_queued", "scheduled"].includes(production.status);
  return production.status === filter;
}

function PipelinePage() {
  const { state, activeChannelId } = useStudio();
  const [filter, setFilter] = useState("all");

  const jobs = inScope(state.jobs, activeChannelId).filter((j) => j.status !== "done");
  const productions = inScope(state.productions, activeChannelId);
  const filtered = productions
    .filter((p) => matchesFilter(p, filter))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const failed = failures(state, activeChannelId);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Production"
        title="Pipeline"
        description="Every run, stage by stage. Cost and failures stay attached to the production that caused them."
        actions={
          <Button asChild size="sm" className="h-8 gap-1.5 text-[12.5px]">
            <Link to="/create">
              <Plus className="h-3.5 w-3.5" />
              New run
            </Link>
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Running now" value={jobs.filter((j) => j.status === "running").length} hint={`${jobs.length} in flight`} />
        <StatTile label="Waiting review" value={pendingReview(state, activeChannelId).length} tone="review" />
        <StatTile label="Failed" value={failed.length} tone="failed" hint={failed[0] ? failed[0].title : "Nothing broken"} />
        <StatTile label="Live" value={published(state, activeChannelId).length} hint="Published to a platform" />
      </div>

      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">In production</h2>
            <p className="mt-0.5 text-[12px] text-muted-foreground">
              {jobs.length === 0 ? "Nothing running." : `${jobs.length} job${jobs.length === 1 ? "" : "s"} moving through the stages.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {LEGEND.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                <span className={cn("h-1.5 w-1.5 rounded-full", item.dot)} />
                {item.label}
              </span>
            ))}
          </div>
        </div>
        <div className="panel divide-y divide-border/70">
          {jobs.length === 0 && (
            <div className="px-4 py-8 text-center">
              <p className="text-[13px] text-muted-foreground">No generation jobs for this scope.</p>
              <Button asChild variant="ghost" size="sm" className="mt-2 h-8 text-[12px] text-[hsl(var(--primary))]">
                <Link to="/create">Start one</Link>
              </Button>
            </div>
          )}
          {jobs.map((job) => (
            <PipelineRow
              key={job.id}
              title={job.topic}
              subtitle={`${channelOf(state, job.channelId)?.name} · started ${fmtDateTime(job.startedAt || job.createdAt)}`}
              status={job.status}
              cost={job.cost}
              stages={jobStages(job)}
              error={job.error}
            />
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Productions</h2>
            <p className="mt-0.5 text-[12px] text-muted-foreground">
              {filtered.length} of {productions.length} in this scope.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => {
              const count = productions.filter((p) => matchesFilter(p, f.id)).length;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11.5px] transition-colors",
                    filter === f.id
                      ? "border-[hsl(var(--primary)/0.45)] bg-[hsl(var(--primary)/0.12)] text-[hsl(var(--primary))]"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {f.label}
                  <span className="num ml-1.5 text-[10.5px] opacity-60">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="panel divide-y divide-border/70">
          {filtered.length === 0 && (
            <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">
              Nothing matches this filter.
            </p>
          )}
          {filtered.map((production) => (
            <PipelineRow
              key={production.id}
              title={production.title}
              subtitle={`${channelOf(state, production.channelId)?.name} · ${production.format === "long" ? "Long-form" : "Short"} · ${fmtDateTime(production.createdAt)}`}
              status={production.status}
              cost={production.cost}
              stages={production.stages}
              error={production.error}
            />
          ))}
        </div>
      </section>

      {failed.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-[hsl(var(--status-failed)/0.22)] bg-[hsl(var(--status-failed)/0.04)] p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--status-failed))]" />
          <div>
            <p className="text-[12.5px] font-medium text-foreground">
              Failures keep their spend — {fmtMoney(failed.reduce((s, p) => s + (p.cost || 0), 0))} recorded on{" "}
              {failed.length} run{failed.length === 1 ? "" : "s"}.
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
              Open a row to see the stage it stopped at. Re-runs start from the failed stage, not from research.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function jobStages(job) {
  const order = ["research", "script", "narration", "visuals", "video", "qa", "review", "publish"];
  const idx = order.indexOf(job.stage);
  return order.map((key, i) => ({
    key,
    label: key.charAt(0).toUpperCase() + key.slice(1),
    status: i < idx ? "done" : i === idx ? (job.status === "queued" ? "queued" : "running") : "queued",
  }));
}
export default PipelinePage;
