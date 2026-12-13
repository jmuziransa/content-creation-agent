"use client";

import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "@/lib/nav";
import { BarChart3, Radio } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import StatusPill from "@/components/studio/StatusPill";
import { Field, inputClass, selectClass, textareaClass, ToggleChip } from "@/components/studio/wizard/Chips";
import { useStudio } from "@/lib/studio/StudioProvider";
import { MODES, NICHES, PLATFORMS } from "@/lib/studio/data";
import { fmtMoney } from "@/lib/studio/format";
import { modeOf, monthlySpend } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

const WINDOWS = ["07:00", "09:00", "11:00", "13:00", "17:00", "18:00", "20:00"];
const LANGUAGES = [
  { id: "en", label: "English" },
  { id: "fr", label: "French" },
  { id: "sw", label: "Swahili" },
  { id: "es", label: "Spanish" },
];
const ZONES = ["UTC", "Africa/Kampala", "Africa/Nairobi", "America/New_York", "Europe/London", "Europe/Berlin"];
const GOALS = ["Views", "Watch hours", "Subscribers", "Revenue", "Engagement"];

const SECTIONS = [
  { id: "basics", label: "Basics" },
  { id: "audience", label: "Audience & goals" },
  { id: "guardrails", label: "Guardrails" },
  { id: "automation", label: "Automation" },
  { id: "formats", label: "Formats & windows" },
  { id: "mode", label: "Mode & engine" },
  { id: "readiness", label: "Readiness" },
  { id: "danger", label: "Danger zone" },
];

function Section({ id, title, description, aside, children }) {
  return (
    <section id={id} className="panel scroll-mt-24 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
          {description && <p className="mt-1 text-[12px] text-muted-foreground">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function ChannelSettingsPage() {
  const { channelId } = useParams();
  const { state, updateChannel, setActiveChannel } = useStudio();
  const channel = state.channels.find((c) => c.id === channelId);
  const [draft, setDraft] = useState(channel);

  useEffect(() => {
    setDraft(channel);
    if (channel) setActiveChannel(channel.id);
  }, [channelId]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(channel), [draft, channel]);

  if (!channel || !draft) {
    return (
      <EmptyState
        icon={Radio}
        title="Channel not found"
        body="It may have been removed. Pick another channel from the channels page."
        action={
          <Button asChild size="sm" variant="outline" className="h-8 text-[12.5px]">
            <Link to="/channels">Back to channels</Link>
          </Button>
        }
      />
    );
  }

  const patch = (p) => setDraft((d) => ({ ...d, ...p }));
  const patchGate = (key, value) => patch({ gates: { ...draft.gates, [key]: value } });
  const patchBrand = (key, value) => patch({ brand: { ...draft.brand, [key]: value } });
  const patchFormat = (format, p) =>
    patch({ formats: draft.formats.map((f) => (f.format === format ? { ...f, ...p } : f)) });
  const toggleInFormat = (format, key, value) => {
    const current = draft.formats.find((f) => f.format === format)?.[key] || [];
    patchFormat(format, { [key]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] });
  };

  const save = () => {
    const next = { ...draft, updatedAt: new Date().toISOString() };
    updateChannel(channel.id, next);
    setDraft(next);
    toast.success("Channel updated", { description: "Changes apply to the next production." });
  };

  const readiness = [
    { label: "Visual engine", detail: `${draft.engineId} · ${draft.harnessId}`, ok: true },
    { label: "Script provider", detail: "Workspace default", ok: true },
    { label: "Narration provider", detail: "Workspace default", ok: true },
    {
      label: "Review gate",
      detail: draft.gates.approvalRequired ? "Approval required before publish" : "Publishes after QA",
      ok: true,
    },
    { label: "Platform connection", detail: "Not connected in this prototype", ok: false },
  ];

  return (
    <div className="pb-20">
      <PageHeader
        eyebrow={`${draft.niche} · ${modeOf(draft.modeId)}`}
        title={draft.name}
        description="Basics, guardrails, automation and the engine, in one surface."
        actions={
          <>
            <StatusPill status={draft.status} />
            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 text-[12.5px]">
              <Link to="/channels/$channelId/analytics" params={{ channelId: channel.id }}>
                <BarChart3 className="h-3.5 w-3.5" />
                Analytics
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid gap-8 lg:grid-cols-[176px_minmax(0,1fr)]">
        <nav className="hidden lg:block">
          <div className="sticky top-20 space-y-0.5">
            <p className="label-caps mb-2 px-3">On this page</p>
            {SECTIONS.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="block rounded-md px-3 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-white/[0.03] hover:text-foreground"
              >
                {section.label}
              </a>
            ))}
          </div>
        </nav>

        <div className="space-y-6">
          <Section id="basics" title="Basics" description="How the channel describes itself and where it publishes from.">
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Name">
                <input value={draft.name} onChange={(e) => patch({ name: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Niche">
                <select value={draft.niche} onChange={(e) => patch({ niche: e.target.value })} className={selectClass}>
                  {[...new Set([draft.niche, ...NICHES])].map((n) => (
                    <option key={n} value={n} className="bg-[#14161a]">
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Description" className="sm:col-span-2">
                <textarea
                  value={draft.description}
                  onChange={(e) => patch({ description: e.target.value })}
                  className={textareaClass}
                />
              </Field>
              <Field label="Language">
                <select value={draft.language} onChange={(e) => patch({ language: e.target.value })} className={selectClass}>
                  {LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id} className="bg-[#14161a]">
                      {l.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Timezone" hint="Publish windows are resolved in this zone.">
                <select value={draft.timezone} onChange={(e) => patch({ timezone: e.target.value })} className={selectClass}>
                  {[...new Set([draft.timezone, ...ZONES])].map((z) => (
                    <option key={z} value={z} className="bg-[#14161a]">
                      {z}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Tone">
                <input value={draft.brand.tone} onChange={(e) => patchBrand("tone", e.target.value)} className={inputClass} />
              </Field>
              <Field label="Closing line">
                <input value={draft.brand.cta} onChange={(e) => patchBrand("cta", e.target.value)} className={inputClass} />
              </Field>
              <Field label="Voice notes" className="sm:col-span-2">
                <textarea
                  value={draft.brand.voice}
                  onChange={(e) => patchBrand("voice", e.target.value)}
                  className={textareaClass}
                />
              </Field>
              <Field label="Banned topics" hint="Comma separated." className="sm:col-span-2">
                <input
                  value={(draft.brand.bannedTopics || []).join(", ")}
                  onChange={(e) =>
                    patchBrand("bannedTopics", e.target.value.split(",").map((t) => t.trim()).filter(Boolean))
                  }
                  className={inputClass}
                />
              </Field>
            </div>
          </Section>

          <Section
            id="audience"
            title="Audience & goals"
            description="Who this channel is for, and the number the operator optimises against."
          >
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Audience" hint="Plain language. It shapes every script brief." className="sm:col-span-2">
                <textarea
                  value={draft.audience || ""}
                  onChange={(e) => patch({ audience: e.target.value })}
                  placeholder="Who is watching, and what do they already know?"
                  className={textareaClass}
                />
              </Field>
              <Field label="Success metric">
                <select
                  value={draft.successMetric || "Views"}
                  onChange={(e) => patch({ successMetric: e.target.value })}
                  className={selectClass}
                >
                  {GOALS.map((goal) => (
                    <option key={goal} value={goal} className="bg-[#14161a]">
                      {goal}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Content pillars" hint="Comma separated.">
                <input
                  value={(draft.brand.pillars || []).join(", ")}
                  onChange={(e) =>
                    patchBrand("pillars", e.target.value.split(",").map((t) => t.trim()).filter(Boolean))
                  }
                  className={inputClass}
                />
              </Field>
            </div>
          </Section>

          <Section
            id="guardrails"
            title="Guardrails"
            description="Caps, gates and dry run for this channel."
            aside={
              <span className="num rounded-lg border border-border/80 bg-white/[0.02] px-2.5 py-1 text-[11px] text-muted-foreground">
                {fmtMoney(monthlySpend(state, channel.id), 0)} spent this month
              </span>
            }
          >
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Monthly budget cap">
                <input
                  type="number"
                  min="0"
                  value={draft.monthlyBudgetCap}
                  onChange={(e) => patch({ monthlyBudgetCap: Number(e.target.value) })}
                  className={`${inputClass} num`}
                />
              </Field>
              <Field label="Per-production cap">
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={draft.perVideoCap}
                  onChange={(e) => patch({ perVideoCap: Number(e.target.value) })}
                  className={`${inputClass} num`}
                />
              </Field>
            </div>

            <div className="mt-5 divide-y divide-border/70 rounded-xl border border-border/80 bg-white/[0.015] px-4">
              {[
                { key: "approvalRequired", title: "Review before publish", hint: "QA-passed work waits for your approval." },
                { key: "qaGate", title: "QA gate", hint: "A failed check stops the production." },
                { key: "disclosureGate", title: "AI disclosure", hint: "Adds a synthetic-media label where supported." },
              ].map((row) => (
                <div key={row.key} className="flex items-start justify-between gap-4 py-3">
                  <div>
                    <p className="text-[12.5px] font-medium text-foreground">{row.title}</p>
                    <p className="mt-0.5 text-[11.5px] text-muted-foreground">{row.hint}</p>
                  </div>
                  <Switch checked={!!draft.gates[row.key]} onCheckedChange={(v) => patchGate(row.key, v)} className="mt-0.5 shrink-0" />
                </div>
              ))}
              <div className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="text-[12.5px] font-medium text-foreground">Dry run</p>
                  <p className="mt-0.5 text-[11.5px] text-muted-foreground">Renders and QA run, but nothing is published.</p>
                </div>
                <Switch checked={!!draft.dryRun} onCheckedChange={(v) => patch({ dryRun: v })} className="mt-0.5 shrink-0" />
              </div>
            </div>
          </Section>

          <Section
            id="automation"
            title="Automation"
            description="What runs on its own, and what waits for you."
          >
            <div className="mt-5 divide-y divide-border/70 rounded-xl border border-border/80 bg-white/[0.015] px-4">
              <div className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="text-[12.5px] font-medium text-foreground">Run this channel on its schedule</p>
                  <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                    Plans, produces and queues work at the publish windows. Turn it off to only create manually.
                  </p>
                </div>
                <Switch
                  checked={!draft.automationPaused}
                  onCheckedChange={(v) => patch({ automationPaused: !v })}
                  className="mt-0.5 shrink-0"
                />
              </div>
              <div className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="text-[12.5px] font-medium text-foreground">Operator strategy</p>
                  <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                    Pauses planning only. In-flight productions finish.
                  </p>
                </div>
                <Switch
                  checked={!draft.operatorPaused}
                  onCheckedChange={(v) => patch({ operatorPaused: !v })}
                  className="mt-0.5 shrink-0"
                />
              </div>
            </div>
            <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">
              New channels start paused. Nothing bypasses the review gate while automation is on.
            </p>
          </Section>

          <Section
            id="formats"
            title="Formats & publish windows"
            description="Only the formats this channel is allowed to produce."
          >
            <div className="mt-5 space-y-4">
              {draft.formats.map((format) => (
                <div key={format.format} className="rounded-xl border border-border/80 bg-white/[0.015] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[13px] font-medium text-foreground">
                        {format.format === "long" ? "Long-form" : "Shorts"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground num">
                        {format.aspectRatio} · max {format.maxDurationSeconds}s · {format.captionStyle}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <select
                        value={format.videosPerWeek}
                        onChange={(e) => patchFormat(format.format, { videosPerWeek: Number(e.target.value) })}
                        className={`${selectClass} w-32`}
                      >
                        {[1, 2, 3, 5, 6, 8, 10].map((n) => (
                          <option key={n} value={n} className="bg-[#14161a]">
                            {n}/week
                          </option>
                        ))}
                      </select>
                      <Switch
                        checked={format.enabled !== false}
                        onCheckedChange={(v) => patchFormat(format.format, { enabled: v })}
                      />
                    </div>
                  </div>

                  <div className="mt-3">
                    <p className="mb-2 text-[11px] text-muted-foreground">Windows ({draft.timezone})</p>
                    <div className="flex flex-wrap gap-1.5">
                      {WINDOWS.map((w) => (
                        <ToggleChip
                          key={w}
                          active={(format.publishWindows || []).includes(w)}
                          onClick={() => toggleInFormat(format.format, "publishWindows", w)}
                        >
                          {w}
                        </ToggleChip>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3">
                    <p className="mb-2 text-[11px] text-muted-foreground">Platforms</p>
                    <div className="flex flex-wrap gap-1.5">
                      {PLATFORMS.map((p) => (
                        <ToggleChip
                          key={p}
                          active={(format.platforms || []).includes(p)}
                          onClick={() => toggleInFormat(format.format, "platforms", p)}
                        >
                          {p}
                        </ToggleChip>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section
            id="mode"
            title="Mode & engine"
            description="The mode is locked after the first production. Changing it starts a new mode revision."
          >
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {MODES.filter((m) => m.id === draft.modeId).map((mode) => (
                <div key={mode.id} className="rounded-xl border border-[hsl(var(--primary)/0.35)] bg-[hsl(var(--primary)/0.05)] p-4">
                  <p className="text-[13px] font-medium text-foreground">{mode.label}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {mode.engine} · {mode.cost} · {mode.bestFor}
                  </p>
                  <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">{mode.description}</p>
                </div>
              ))}
              <div className="rounded-xl border border-border/80 bg-white/[0.015] p-4">
                <p className="text-[12.5px] font-medium text-foreground">Engine</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                  {draft.engineId} · harness {draft.harnessId}. Providers are bound per capability, not per channel.
                </p>
                <p className="mt-2 text-[11px] text-muted-foreground num">
                  Mode revision {draft.modeRevision || 1} · locked {draft.modeLocked ? "yes" : "no"}
                </p>
              </div>
            </div>
          </Section>

          <Section
            id="readiness"
            title="Readiness"
            description="What this channel needs before it can publish without you."
          >
            <ul className="mt-4 divide-y divide-border/70 rounded-xl border border-border/80 bg-white/[0.015] px-4">
              {readiness.map((check) => (
                <li key={check.label} className="flex items-start justify-between gap-4 py-3">
                  <div className="flex items-start gap-2.5">
                    <span
                      className={cn(
                        "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                        check.ok ? "bg-[hsl(var(--status-live))]" : "bg-[hsl(var(--status-review))]",
                      )}
                    />
                    <div>
                      <p className="text-[12.5px] font-medium text-foreground">{check.label}</p>
                      <p className="mt-0.5 text-[11.5px] text-muted-foreground">{check.detail}</p>
                    </div>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 text-[10.5px] uppercase tracking-wider",
                      check.ok ? "text-[hsl(var(--status-live))]" : "text-[hsl(var(--status-review))]",
                    )}
                  >
                    {check.ok ? "Ready" : "Needs setup"}
                  </span>
                </li>
              ))}
            </ul>
          </Section>

          <Section
            id="danger"
            title="Danger zone"
            description="Pausing stops production without deleting anything already made."
          >
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-white/[0.015] px-4 py-3">
              <div>
                <p className="text-[12.5px] font-medium text-foreground">
                  {draft.status === "paused" ? "Channel is paused" : "Pause this channel"}
                </p>
                <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                  Scheduled runs stop. Nothing is deleted, and you can resume at any time.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-[12.5px]"
                onClick={() => patch({ status: draft.status === "paused" ? "live" : "paused" })}
              >
                {draft.status === "paused" ? "Resume channel" : "Pause channel"}
              </Button>
            </div>
          </Section>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border/80 bg-background/90 backdrop-blur-xl lg:pl-60">
        <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-3 px-4 py-3 lg:px-8">
          <p className="text-[11.5px] text-muted-foreground">{dirty ? "Unsaved changes" : "Everything saved"}</p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="h-8 text-[12.5px]" disabled={!dirty} onClick={() => setDraft(channel)}>
              Discard
            </Button>
            <Button size="sm" className="h-8 text-[12.5px]" disabled={!dirty} onClick={save}>
              Save changes
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
export default ChannelSettingsPage;
