"use client";

import { Check } from "lucide-react";
import { MODES, NICHES } from "@/lib/studio/data";
import { Field, inputClass, selectClass, ToggleChip } from "@/components/studio/wizard/Chips";
import { cn } from "@/lib/utils";

export default function StepMode({ draft, update }) {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-heading text-[22px] font-semibold tracking-[-0.02em]">What are we making?</h2>
        <p className="mt-1.5 text-[13px] text-muted-foreground">
          Name the channel, place it in a niche, and pick the engine that will produce it.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Channel name">
          <input
            autoFocus
            value={draft.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder="The Quiet Engineer"
            className={inputClass}
          />
        </Field>
        <Field label="Niche">
          <select value={draft.niche} onChange={(e) => update({ niche: e.target.value })} className={selectClass}>
            {NICHES.map((n) => (
              <option key={n} value={n} className="bg-[#14161a]">
                {n}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div>
        <p className="label-caps mb-3">Production mode</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {MODES.map((mode) => {
            const active = draft.modeId === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => update({ modeId: mode.id })}
                className={cn(
                  "relative rounded-xl border p-4 text-left transition-all duration-200",
                  active
                    ? "border-[hsl(var(--primary)/0.5)] bg-[hsl(var(--primary)/0.06)] shadow-[0_0_40px_-24px_hsl(var(--primary))]"
                    : "border-border bg-white/[0.015] hover:border-white/[0.16] hover:bg-white/[0.03]",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[13.5px] font-medium text-foreground">{mode.label}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {mode.engine} · {mode.cost} · {mode.bestFor}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                      active
                        ? "border-[hsl(var(--primary))] bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]"
                        : "border-border",
                    )}
                  >
                    {active && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                  </span>
                </div>
                <p className="mt-2.5 text-[12px] leading-relaxed text-muted-foreground">{mode.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11.5px] text-muted-foreground">Language</span>
        <ToggleChip active>English</ToggleChip>
        <span className="ml-2 text-[11.5px] text-muted-foreground">Mode locks after the first production</span>
      </div>
    </div>
  );
}