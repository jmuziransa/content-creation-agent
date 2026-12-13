"use client";

import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import PageHeader from "@/components/studio/PageHeader";
import { Field, inputClass, selectClass } from "@/components/studio/wizard/Chips";
import { useStudio } from "@/lib/studio/StudioProvider";
import { cn } from "@/lib/utils";

const ZONES = ["UTC", "Africa/Nairobi", "Africa/Kampala", "America/New_York", "Europe/London", "Europe/Berlin"];
const PROVIDERS = [
  { task: "Scripts and planning", value: "Gemini · OpenAI · OpenRouter", ok: true },
  { task: "Narration", value: "Edge-TTS (local)", ok: true },
  { task: "Images and footage", value: "Pexels · Pixabay", ok: true },
  { task: "Video clips", value: "Not configured", ok: false },
];

const EMPTY_SETTINGS = { workspaceName: "", timezone: "UTC", notifications: {}, retention: {} };

function StudioSettingsPage() {
  const { state, updateSettings } = useStudio();
  const settings = state.settings || EMPTY_SETTINGS;
  const [draft, setDraft] = useState(settings);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(settings), [draft, settings]);

  const patch = (p) => setDraft((d) => ({ ...d, ...p }));
  const patchNested = (key, p) => setDraft((d) => ({ ...d, [key]: { ...d[key], ...p } }));

  const save = () => {
    updateSettings(draft);
    toast.success("Settings saved", { description: "New runs use these defaults." });
  };

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        description="Studio-wide defaults. Channel voice, budget and schedule live in each channel's own settings."
      />

      <section className="panel p-5">
        <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">General</h2>
        <p className="mt-1 text-[12px] text-muted-foreground">The name and clock everything else follows.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label="Workspace name">
            <input
              value={draft.workspaceName || ""}
              onChange={(e) => patch({ workspaceName: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Timezone" hint="Publish windows resolve in each channel's own zone.">
            <select value={draft.timezone || "UTC"} onChange={(e) => patch({ timezone: e.target.value })} className={selectClass}>
              {[...new Set([draft.timezone || "UTC", ...ZONES])].map((zone) => (
                <option key={zone} value={zone} className="bg-[#14161a]">
                  {zone}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Publishing defaults</h2>
        <p className="mt-1 text-[12px] text-muted-foreground">Applied to new channels. Existing channels keep their own gates.</p>
        <div className="mt-5 divide-y divide-border/70 rounded-xl border border-border/80 bg-white/[0.015] px-4">
          <div className="flex items-start justify-between gap-4 py-3">
            <div>
              <p className="text-[12.5px] font-medium text-foreground">Review before publish</p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">New channels wait for approval.</p>
            </div>
            <Switch
              checked={!!draft.defaultReview}
              onCheckedChange={(v) => patch({ defaultReview: v })}
              className="mt-0.5 shrink-0"
            />
          </div>
          <div className="flex items-start justify-between gap-4 py-3">
            <div>
              <p className="text-[12.5px] font-medium text-foreground">Auto-publish on the schedule</p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                Approved work goes out at its window without another click.
              </p>
            </div>
            <Switch checked={!!draft.autoPublish} onCheckedChange={(v) => patch({ autoPublish: v })} className="mt-0.5 shrink-0" />
          </div>
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Notifications</h2>
        <p className="mt-1 text-[12px] text-muted-foreground">Only what needs a decision from you.</p>
        <div className="mt-5 divide-y divide-border/70 rounded-xl border border-border/80 bg-white/[0.015] px-4">
          {[
            { key: "reviewReady", title: "A production is ready for review", hint: "Sent the moment QA passes." },
            { key: "publishFailed", title: "A publish or render failed", hint: "Includes the stage it stopped at." },
            { key: "weeklyDigest", title: "Weekly performance digest", hint: "Views, revenue and what changed." },
          ].map((row) => (
            <div key={row.key} className="flex items-start justify-between gap-4 py-3">
              <div>
                <p className="text-[12.5px] font-medium text-foreground">{row.title}</p>
                <p className="mt-0.5 text-[11.5px] text-muted-foreground">{row.hint}</p>
              </div>
              <Switch
                checked={!!draft.notifications?.[row.key]}
                onCheckedChange={(v) => patchNested("notifications", { [row.key]: v })}
                className="mt-0.5 shrink-0"
              />
            </div>
          ))}
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Data retention</h2>
        <p className="mt-1 text-[12px] text-muted-foreground">Final videos are never deleted automatically.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label="Keep audit records (days)">
            <input
              type="number"
              min="7"
              value={draft.retention?.auditDays ?? 90}
              onChange={(e) => patchNested("retention", { auditDays: Number(e.target.value) })}
              className={`${inputClass} num`}
            />
          </Field>
          <Field label="Keep finished jobs (days)">
            <input
              type="number"
              min="1"
              value={draft.retention?.jobsDays ?? 30}
              onChange={(e) => patchNested("retention", { jobsDays: Number(e.target.value) })}
              className={`${inputClass} num`}
            />
          </Field>
        </div>
        <div className="mt-4 flex items-start justify-between gap-4 rounded-xl border border-border/80 bg-white/[0.015] px-4 py-3">
          <div>
            <p className="text-[12.5px] font-medium text-foreground">Keep final videos</p>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">Only intermediate artifacts are pruned.</p>
          </div>
          <Switch
            checked={draft.retention?.keepFinalVideos !== false}
            onCheckedChange={(v) => patchNested("retention", { keepFinalVideos: v })}
            className="mt-0.5 shrink-0"
          />
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Providers</h2>
        <p className="mt-1 text-[12px] text-muted-foreground">Bound per capability, shared by every channel.</p>
        <ul className="mt-4 divide-y divide-border/70 rounded-xl border border-border/80 bg-white/[0.015] px-4">
          {PROVIDERS.map((provider) => (
            <li key={provider.task} className="flex items-start justify-between gap-4 py-3">
              <div>
                <p className="text-[12.5px] font-medium text-foreground">{provider.task}</p>
                <p className="mt-0.5 text-[11.5px] text-muted-foreground">{provider.value}</p>
              </div>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 text-[10.5px] uppercase tracking-wider",
                  provider.ok ? "text-[hsl(var(--status-live))]" : "text-[hsl(var(--status-review))]",
                )}
              >
                {provider.ok && <Check className="h-3 w-3" />}
                {provider.ok ? "Ready" : "Needs setup"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border/80 bg-background/90 backdrop-blur-xl lg:pl-60">
        <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-3 px-4 py-3 lg:px-8">
          <p className="text-[11.5px] text-muted-foreground">{dirty ? "Unsaved changes" : "Everything saved"}</p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="h-8 text-[12.5px]" disabled={!dirty} onClick={() => setDraft(settings)}>
              Discard
            </Button>
            <Button size="sm" className="h-8 text-[12.5px]" disabled={!dirty} onClick={save}>
              Save settings
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
export default StudioSettingsPage;
