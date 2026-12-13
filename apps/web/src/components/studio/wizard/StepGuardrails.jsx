"use client";

import { MODES } from "@/lib/studio/data";
import { Field, inputClass } from "@/components/studio/wizard/Chips";
import { Switch } from "@/components/ui/switch";

function Toggle({ checked, onChange, title, hint }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-border/70 py-3 first:border-t-0 first:pt-0">
      <div>
        <p className="text-[12.5px] font-medium text-foreground">{title}</p>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} className="mt-0.5 shrink-0" />
    </div>
  );
}

export default function StepGuardrails({ draft, update }) {
  const mode = MODES.find((m) => m.id === draft.modeId);
  const weekly = (draft.formats || []).reduce((sum, f) => sum + Number(f.videosPerWeek || 0), 0);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-heading text-[22px] font-semibold tracking-[-0.02em]">Where are the limits?</h2>
        <p className="mt-1.5 text-[13px] text-muted-foreground">
          Caps and gates are enforced by the pipeline, not by good intentions.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Monthly budget cap" hint="Productions stop before crossing this.">
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">
              $
            </span>
            <input
              type="number"
              min="0"
              step="5"
              value={draft.monthlyBudgetCap}
              onChange={(e) => update({ monthlyBudgetCap: Number(e.target.value) })}
              className={`${inputClass} pl-7 num`}
            />
          </div>
        </Field>
        <Field label="Per-production cap" hint="A single video never costs more than this.">
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">
              $
            </span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={draft.perVideoCap}
              onChange={(e) => update({ perVideoCap: Number(e.target.value) })}
              className={`${inputClass} pl-7 num`}
            />
          </div>
        </Field>
      </div>

      <div className="rounded-xl border border-border/80 bg-white/[0.015] p-4">
        <Toggle
          checked={draft.approvalRequired}
          onChange={(v) => update({ approvalRequired: v })}
          title="Review before publish"
          hint="Every QA-passed production waits for your approval. Turn off to auto-publish."
        />
        <Toggle
          checked={draft.dryRun}
          onChange={(v) => update({ dryRun: v })}
          title="Dry run"
          hint="Renders and QA run, but nothing leaves the studio."
        />
        <Toggle
          checked={draft.disclosureGate}
          onChange={(v) => update({ disclosureGate: v })}
          title="AI disclosure"
          hint="Adds a synthetic-media label wherever the platform supports it."
        />
      </div>

      <div className="rounded-xl border border-border/80 bg-white/[0.015] p-4">
        <p className="label-caps mb-3">Review</p>
        <dl className="space-y-2.5 text-[12.5px]">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">Channel</dt>
            <dd className="text-right text-foreground">{draft.name || "Untitled"}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">Mode</dt>
            <dd className="text-right text-foreground">
              {mode?.label} · {mode?.engine}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">Tone</dt>
            <dd className="text-right text-foreground">{draft.tone}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">Cadence</dt>
            <dd className="text-right text-foreground num">≈ {weekly}/week</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">Budget</dt>
            <dd className="text-right text-foreground num">
              ${Number(draft.monthlyBudgetCap || 0).toFixed(0)}/mo · $
              {Number(draft.perVideoCap || 0).toFixed(2)}/video
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}