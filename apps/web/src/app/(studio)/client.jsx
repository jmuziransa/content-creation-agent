"use client";

import { useNavigate } from "@/lib/nav";
import { ArrowRight, ArrowUpRight, CircleCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import PipelineRail from "@/components/studio/PipelineRail";
import ProductionCard from "@/components/studio/ProductionCard";
import StatTile from "@/components/studio/StatTile";
import StatusPill from "@/components/studio/StatusPill";
import { useStudio } from "@/lib/studio/StudioProvider";
import { fmtDateLong, fmtDateTime, fmtDuration, fmtMoney, fmtPct } from "@/lib/studio/format";
import {
  channelOf,
  failures,
  inScope,
  monthlyCap,
  monthlySpend,
  pendingReview,
  publishQueue,
  published,
  scopeLabel,
} from "@/lib/studio/selectors";

function TodayPage() {
  const { state, activeChannelId, approve } = useStudio();
  const navigate = useNavigate();

  const scope = scopeLabel(state, activeChannelId);
  const pending = pendingReview(state, activeChannelId);
  const queue = publishQueue(state, activeChannelId);
  const live = published(state, activeChannelId);
  const broken = failures(state, activeChannelId);
  const jobs = inScope(state.jobs, activeChannelId).filter((j) => j.status !== "done");
  const spend = monthlySpend(state, activeChannelId);
  const cap = monthlyCap(state, activeChannelId);
  const scheduled = queue.filter((p) => p.scheduledFor);

  const handleApprove = (id) => {
    const production = state.productions.find((p) => p.id === id);
    approve(id);
    toast.success("Approved and queued", {
      description: `${production?.title || "Production"} moves to the publish queue.`,
    });
  };

  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow={fmtDateLong(new Date().toISOString())}
        title="Today"
        description={`Approvals first, then the pipeline. ${
          scope === "All channels" ? "Every channel, unscoped." : `Scoped to ${scope}.`
        }`}
        actions={
          <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 text-[12.5px]">
            <a href="#pipeline">
              Pipeline
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </Button>
        }
      />

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="font-heading text-[17px] font-semibold tracking-[-0.01em]">Needs your review</h2>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {pending.length === 0
                ? "Nothing waiting. The system is producing on its own."
                : `${pending.length} production${pending.length === 1 ? "" : "s"} waiting for a decision.`}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 gap-1 text-[12.5px] text-muted-foreground hover:text-foreground"
            onClick={() => navigate({ to: "/review" })}
          >
            Open queue
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        {pending.length === 0 ? (
          <EmptyState
            icon={CircleCheck}
            title="The queue is clear"
            body="Every production has a decision. New ones land here the moment QA passes."
            action={
              <Button asChild size="sm" variant="outline" className="h-8 text-[12.5px]">
                <a href="#pipeline">Watch the pipeline</a>
              </Button>
            }
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {pending.slice(0, 3).map((production) => (
              <ProductionCard
                key={production.id}
                production={production}
                channel={channelOf(state, production.channelId)}
                onApprove={handleApprove}
                onOpen={(id) => navigate({ to: "/review", search: { production: id } })}
              />
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="In production"
          value={jobs.length}
          hint={
            jobs[0]
              ? `${jobs[0].topic} · ${jobs[0].stage}`
              : "No generation running right now"
          }
        />
        <StatTile
          label="Awaiting review"
          value={pending.length}
          tone="review"
          hint={pending[0] ? `Oldest: ${fmtDateTime(pending[0].createdAt)}` : "Queue clear"}
        />
        <StatTile
          label="Scheduled"
          value={scheduled.length}
          hint={
            scheduled[0]
              ? `Next at ${fmtDateTime(scheduled[0].scheduledFor)}`
              : "Nothing on the calendar"
          }
        />
        <StatTile
          label="Spend this month"
          value={fmtMoney(spend, 0)}
          progress={cap ? (spend / cap) * 100 : 0}
          tone={cap && spend / cap > 0.8 ? "failed" : "primary"}
          hint={`${fmtMoney(cap, 0)} cap · ${cap ? Math.round((spend / cap) * 100) : 0}% used`}
        />
      </section>

      <section id="pipeline" className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <div className="mb-4 flex items-end justify-between">
            <div>
              <h2 className="font-heading text-[17px] font-semibold tracking-[-0.01em]">Live pipeline</h2>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                Research → script → narration → visuals → video → QA → review → publish.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1 text-[12.5px] text-muted-foreground hover:text-foreground"
              onClick={() => navigate({ to: "/pipeline" })}
            >
              All jobs
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="panel divide-y divide-border/70">
            {jobs.length === 0 && (
              <div className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                Nothing in production for this scope.
              </div>
            )}
            {jobs.map((job) => (
              <div key={job.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-[13.5px] font-medium text-foreground">{job.topic}</p>
                    <StatusPill status={job.status} />
                  </div>
                  <p className="mt-1 text-[11.5px] text-muted-foreground">
                    {channelOf(state, job.channelId)?.name} · {job.format === "long" ? "Long" : "Short"} ·{" "}
                    <span className="num">{fmtMoney(job.cost)}</span> spent
                  </p>
                </div>
                <div className="w-full shrink-0 sm:w-44">
                  <PipelineRail stages={jobStages(job)} />
                </div>
              </div>
            ))}
          </div>

          {broken.length > 0 && (
            <div className="panel mt-4 border-[hsl(var(--status-failed)/0.24)] bg-[hsl(var(--status-failed)/0.04)] p-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[hsl(var(--status-failed))]" />
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-foreground">
                    {broken.length} failed production{broken.length === 1 ? "" : "s"} need attention
                  </p>
                  <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">
                    {broken[0].title} — {broken[0].error}
                  </p>
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto px-0 pt-1.5 text-[12px] text-[hsl(var(--status-failed))]"
                    onClick={() => navigate({ to: "/pipeline" })}
                  >
                    Inspect failures
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Publish queue</h2>
              <span className="num text-[11px] text-muted-foreground">{queue.length}</span>
            </div>
            <div className="panel divide-y divide-border/70">
              {queue.length === 0 && (
                <p className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
                  Nothing queued yet.
                </p>
              )}
              {queue.slice(0, 4).map((production) => (
                <div key={production.id} className="px-4 py-3">
                  <p className="truncate text-[12.5px] font-medium text-foreground">{production.title}</p>
                  <p className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                    <StatusPill status={production.status} dot={false} className="px-1.5 py-0 text-[10px]" />
                    {production.scheduledFor ? fmtDateTime(production.scheduledFor) : "Awaiting window"}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Recently live</h2>
              <Sparkles className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
            <div className="panel divide-y divide-border/70">
              {live.length === 0 && (
                <p className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
                  Nothing published in this scope yet.
                </p>
              )}
              {live.slice(0, 3).map((production) => (
                <div key={production.id} className="px-4 py-3">
                  <p className="truncate text-[12.5px] font-medium text-foreground">{production.title}</p>
                  <p className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="num">{production.stats ? `${(production.stats.views / 1000).toFixed(1)}K views` : "—"}</span>
                    <span className="text-border">·</span>
                    <span className="num">{production.stats ? fmtPct(production.stats.ctr, 1) : "—"} CTR</span>
                    <span className="text-border">·</span>
                    {fmtDuration(production.durationSeconds)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="panel p-4">
            <p className="label-caps">Next up</p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">
              {queue[0]
                ? `${queue[0].title} publishes ${queue[0].scheduledFor ? fmtDateTime(queue[0].scheduledFor) : "at the next window"}.`
                : "No publishes scheduled. Approve something to fill the calendar."}
            </p>
          </div>
        </div>
      </section>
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
export default TodayPage;
