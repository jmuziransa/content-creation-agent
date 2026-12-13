"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { TONES } from "@/lib/studio/data";
import { Field, inputClass, textareaClass, ToggleChip } from "@/components/studio/wizard/Chips";
import { cn } from "@/lib/utils";

export default function StepVoice({ draft, update }) {
  const [advanced, setAdvanced] = useState(false);
  const [pillarDraft, setPillarDraft] = useState("");

  const addPillar = () => {
    const value = pillarDraft.trim();
    if (!value) return;
    update({ pillars: [...new Set([...(draft.pillars || []), value])] });
    setPillarDraft("");
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-heading text-[22px] font-semibold tracking-[-0.02em]">How should it sound?</h2>
        <p className="mt-1.5 text-[13px] text-muted-foreground">
          Pick one tone. Everything the system writes is measured against it.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {TONES.map((tone) => {
          const active = draft.tone === tone.label;
          return (
            <button
              key={tone.id}
              type="button"
              onClick={() => update({ tone: tone.label })}
              className={cn(
                "rounded-xl border p-4 text-left transition-colors duration-200",
                active
                  ? "border-[hsl(var(--primary)/0.5)] bg-[hsl(var(--primary)/0.06)]"
                  : "border-border bg-white/[0.015] hover:border-white/[0.16]",
              )}
            >
              <p className="text-[13.5px] font-medium text-foreground">{tone.label}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{tone.hint}</p>
            </button>
          );
        })}
      </div>

      <Field
        label="Voice notes"
        hint="One or two sentences the scriptwriter can follow. Concrete beats clever."
      >
        <textarea
          value={draft.voice}
          onChange={(e) => update({ voice: e.target.value })}
          placeholder="Plain language, no hype. Examples before theory."
          className={textareaClass}
        />
      </Field>

      <div>
        <p className="mb-1.5 text-[12px] font-medium text-foreground">Content pillars</p>
        <div className="flex flex-wrap items-center gap-2">
          {(draft.pillars || []).map((pillar) => (
            <ToggleChip
              key={pillar}
              active
              onClick={() => update({ pillars: draft.pillars.filter((p) => p !== pillar) })}
            >
              {pillar} ×
            </ToggleChip>
          ))}
          <input
            value={pillarDraft}
            onChange={(e) => setPillarDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addPillar();
              }
            }}
            onBlur={addPillar}
            placeholder="Add a pillar and press Enter"
            className={cn(inputClass, "h-8 w-64")}
          />
        </div>
      </div>

      <div className="rounded-xl border border-border/80">
        <button
          type="button"
          onClick={() => setAdvanced((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <span>
            <span className="block text-[12.5px] font-medium text-foreground">Call to action & guardrails</span>
            <span className="block text-[11.5px] text-muted-foreground">
              Optional: the closing line and topics it must never touch
            </span>
          </span>
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", advanced && "rotate-180")}
          />
        </button>
        {advanced && (
          <div className="space-y-4 border-t border-border/70 p-4">
            <Field label="Closing line">
              <input
                value={draft.cta}
                onChange={(e) => update({ cta: e.target.value })}
                placeholder="Save this for the next time you sit down to learn."
                className={inputClass}
              />
            </Field>
            <Field label="Banned topics" hint="Comma separated. The system refuses these outright.">
              <input
                value={(draft.bannedTopics || []).join(", ")}
                onChange={(e) =>
                  update({
                    bannedTopics: e.target.value
                      .split(",")
                      .map((t) => t.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="Crypto price predictions, celebrity gossip"
                className={inputClass}
              />
            </Field>
          </div>
        )}
      </div>
    </div>
  );
}