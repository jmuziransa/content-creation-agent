"use client";

import { useEffect, useState } from "react";
import { Bot, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/studio/PageHeader";
import StatusPill from "@/components/studio/StatusPill";
import { Field, inputClass, selectClass, textareaClass, ToggleChip } from "@/components/studio/wizard/Chips";
import { useStudio } from "@/lib/studio/StudioProvider";
import { fmtDateTime } from "@/lib/studio/format";
import { channelOf } from "@/lib/studio/selectors";

const FORMATS = ["Explainer", "Tutorial", "List", "Review", "Story"];
const LENGTHS = ["Short · under 60s", "Medium · 8-12 min", "Long · 20 min +"];
const OUTCOMES = ["Views", "Watch hours", "Subscribers", "Revenue", "Engagement"];

function buildDraft(channel) {
  const s = channel?.strategy || {};
  return {
    objective: s.objective || "",
    audience: s.audience || channel?.audience || "",
    valueProp: s.valueProp || "",
    pillarsText: (s.pillars || channel?.brand?.pillars || []).join(", "),
    videosPerWeek: s.videosPerWeek ?? 3,
    perRun: s.perRun ?? 1,
    defaultFormat: s.defaultFormat || "Explainer",
    defaultLength: s.defaultLength || "Short · under 60s",
    primaryOutcome: s.primaryOutcome || channel?.successMetric || "Views",
    targetValue: s.targetValue || "",
  };
}

function OperatorPage() {
  const { state, activeChannelId, setActiveChannel, updateChannel, createJob } = useStudio();
  const [channelId, setChannelId] = useState(
    activeChannelId !== "all" ? activeChannelId : state.channels[0]?.id || "",
  );
  const channel = channelOf(state, channelId);
  const [draft, setDraft] = useState(() => buildDraft(channel));

  useEffect(() => {
    setDraft(buildDraft(channelOf(state, channelId)));
  }, [channelId]);

  const patch = (p) => setDraft((d) => ({ ...d, ...p }));

  const save = () => {
    if (!channel) return;
    updateChannel(channel.id, {
      strategy: {
        ...draft,
        pillars: draft.pillarsText.split(",").map((t) => t.trim()).filter(Boolean),
      },
    });
    toast.success("Strategy saved", { description: `${channel.name} will plan against this.` });
  };

  const runNow = () => {
    if (!channel) return;
    createJob({
      channelId: channel.id,
      topic: draft.objective ? draft.objective.slice(0, 90) : `Planning run for ${channel.name}`,
      modeId: channel.modeId,
      format: draft.defaultLength.startsWith("Short") ? "short" : "long",
    });
    toast.success("Planning run queued", { description: "It appears in the pipeline under this channel." });
  };

  const runs = (state.jobs || []).filter((job) => job.channelId === channelId);
  const plan = (state.ideas || []).filter((idea) => idea.channelId === channelId);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Strategy"
        title="AI operator"
        description="Define what this channel is for. The operator turns it into an editorial plan and production runs."
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground">
            <span
              className={
                channel?.operatorPaused
                  ? "h-1.5 w-1.5 rounded-full bg-[hsl(var(--status-review))]"
                  : "h-1.5 w-1.5 rounded-full bg-[hsl(var(--status-live))] anim-pulse"
              }
            />
            {channel?.operatorPaused ? "Paused" : "Active"}
          </span>
        }
      />

      {activeChannelId === "all" && (
        <div className="flex flex-wrap gap-1.5">
          {state.channels.map((c) => (
            <ToggleChip key={c.id} active={c.id === channelId} onClick={() => setChannelId(c.id)}>
              {c.name}
            </ToggleChip>
          ))}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="panel p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Channel strategy</h2>
            <span className="text-[11px] text-muted-foreground">{channel?.name}</span>
          </div>

          <div className="mt-5 space-y-4">
            <Field label="Objective" hint="One sentence. What the channel is trying to prove.">
              <textarea value={draft.objective} onChange={(e) => patch({ objective: e.target.value })} className={textareaClass} />
            </Field>
            <Field label="Audience">
              <textarea value={draft.audience} onChange={(e) => patch({ audience: e.target.value })} className={textareaClass} />
            </Field>
            <Field label="Value proposition">
              <textarea value={draft.valueProp} onChange={(e) => patch({ valueProp: e.target.value })} className={textareaClass} />
            </Field>
            <Field label="Content pillars" hint="Up to 8 themes, comma separated.">
              <input value={draft.pillarsText} onChange={(e) => patch({ pillarsText: e.target.value })} className={inputClass} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Videos per week">
                <input
                  type="number"
                  min="1"
                  value={draft.videosPerWeek}
                  onChange={(e) => patch({ videosPerWeek: Number(e.target.value) })}
                  className={`${inputClass} num`}
                />
              </Field>
              <Field label="Videos per planning run">
                <input
                  type="number"
                  min="1"
                  value={draft.perRun}
                  onChange={(e) => patch({ perRun: Number(e.target.value) })}
                  className={`${inputClass} num`}
                />
              </Field>
              <Field label="Default format">
                <select value={draft.defaultFormat} onChange={(e) => patch({ defaultFormat: e.target.value })} className={selectClass}>
                  {FORMATS.map((f) => (
                    <option key={f} value={f} className="bg-[#14161a]">
                      {f}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Default length">
                <select value={draft.defaultLength} onChange={(e) => patch({ defaultLength: e.target.value })} className={selectClass}>
                  {LENGTHS.map((l) => (
                    <option key={l} value={l} className="bg-[#14161a]">
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Primary outcome">
                <select value={draft.primaryOutcome} onChange={(e) => patch({ primaryOutcome: e.target.value })} className={selectClass}>
                  {OUTCOMES.map((o) => (
                    <option key={o} value={o} className="bg-[#14161a]">
                      {o}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Target value">
                <input
                  value={draft.targetValue}
                  onChange={(e) => patch({ targetValue: e.target.value })}
                  placeholder="e.g. 250K views a month"
                  className={inputClass}
                />
              </Field>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
            <Button size="sm" className="h-8 text-[12.5px]" onClick={save} disabled={!channel}>
              Save strategy
            </Button>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-[12.5px]" onClick={runNow} disabled={!channel}>
              <Play className="h-3.5 w-3.5" />
              Run strategy now
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-[12.5px] text-muted-foreground"
              disabled={!channel}
              onClick={() => {
                updateChannel(channel.id, { operatorPaused: !channel.operatorPaused });
                toast.success(channel.operatorPaused ? "Operator resumed" : "Operator paused");
              }}
            >
              {channel?.operatorPaused ? "Resume operator" : "Pause operator"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-[12.5px] text-muted-foreground"
              onClick={() => setActiveChannel(channelId)}
            >
              Scope studio to this channel
            </Button>
          </div>
        </section>

        <div className="space-y-6">
          <section className="panel p-5">
            <div className="flex items-center gap-2">
              <Bot className="h-3.5 w-3.5 text-muted-foreground" />
              <h2 className="font-heading text-[13.5px] font-semibold tracking-[-0.01em]">Current run</h2>
            </div>
            {runs.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-border/80 px-3 py-6 text-center text-[11.5px] text-muted-foreground">
                No runs yet. Run your strategy to start planning videos.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {runs.slice(0, 3).map((job) => (
                  <div key={job.id} className="rounded-lg border border-border/70 bg-white/[0.015] px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <p className="min-w-0 flex-1 truncate text-[12px] text-foreground">{job.topic}</p>
                      <StatusPill status={job.status} dot={false} className="px-1.5 py-0 text-[9.5px]" />
                    </div>
                    <p className="mt-1 text-[10.5px] text-muted-foreground">
                      {job.stage} · {fmtDateTime(job.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel p-5">
            <h2 className="font-heading text-[13.5px] font-semibold tracking-[-0.01em]">Editorial plan</h2>
            {plan.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-border/80 px-3 py-6 text-center text-[11.5px] text-muted-foreground">
                No editorial plan yet.
              </p>
            ) : (
              <ol className="mt-3 space-y-2.5">
                {plan.slice(0, 5).map((idea) => (
                  <li key={idea.id} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[hsl(var(--primary)/0.7)]" />
                    <div className="min-w-0">
                      <p className="text-[12px] text-foreground">{idea.title}</p>
                      <p className="text-[10.5px] text-muted-foreground">{idea.angle}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
export default OperatorPage;
