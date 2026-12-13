"use client";

import { Check } from "lucide-react";
import { PLATFORMS } from "@/lib/studio/data";
import { Field, selectClass, ToggleChip } from "@/components/studio/wizard/Chips";
import { cn } from "@/lib/utils";

const WINDOWS = ["07:00", "09:00", "11:00", "13:00", "17:00", "18:00", "20:00"];
const FORMATS = [
  { format: "short", label: "Shorts", hint: "9:16 · up to 60s" },
  { format: "long", label: "Long-form", hint: "16:9 · up to 10 min" },
];

export default function StepCadence({ draft, update }) {
  const formats = draft.formats || [];

  const toggleFormat = (format) => {
    const exists = formats.some((f) => f.format === format);
    update({
      formats: exists
        ? formats.filter((f) => f.format !== format)
        : [...formats, { format, videosPerWeek: 3, publishWindows: ["09:00"], platforms: ["youtube"] }],
    });
  };

  const patchFormat = (format, patch) =>
    update({ formats: formats.map((f) => (f.format === format ? { ...f, ...patch } : f)) });

  const toggleIn = (format, key, value) => {
    const current = formats.find((f) => f.format === format)?.[key] || [];
    patchFormat(format, {
      [key]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value],
    });
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-heading text-[22px] font-semibold tracking-[-0.02em]">How often does it publish?</h2>
        <p className="mt-1.5 text-[13px] text-muted-foreground">
          Choose the formats it makes, how many per week, and the windows it may publish in.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {FORMATS.map((option) => {
          const active = formats.some((f) => f.format === option.format);
          return (
            <button
              key={option.format}
              type="button"
              onClick={() => toggleFormat(option.format)}
              className={cn(
                "flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition-colors duration-200",
                active
                  ? "border-[hsl(var(--primary)/0.5)] bg-[hsl(var(--primary)/0.06)]"
                  : "border-border bg-white/[0.015] hover:border-white/[0.16]",
              )}
            >
              <span>
                <span className="block text-[13.5px] font-medium text-foreground">{option.label}</span>
                <span className="mt-0.5 block text-[11.5px] text-muted-foreground">{option.hint}</span>
              </span>
              <span
                className={cn(
                  "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border",
                  active
                    ? "border-[hsl(var(--primary))] bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]"
                    : "border-border",
                )}
              >
                {active && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
              </span>
            </button>
          );
        })}
      </div>

      {formats.length === 0 && (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-[12.5px] text-muted-foreground">
          Pick at least one format to set its cadence.
        </p>
      )}

      {formats.map((f) => (
        <div key={f.format} className="space-y-4 rounded-xl border border-border/80 bg-white/[0.015] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] font-medium text-foreground">
              {f.format === "long" ? "Long-form" : "Shorts"} cadence
            </p>
            <Field label="" className="w-36">
              <select
                value={f.videosPerWeek}
                onChange={(e) => patchFormat(f.format, { videosPerWeek: Number(e.target.value) })}
                className={selectClass}
              >
                {[1, 2, 3, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={n} className="bg-[#14161a]">
                    {n} per week
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div>
            <p className="mb-2 text-[11.5px] text-muted-foreground">Publish windows (UTC)</p>
            <div className="flex flex-wrap gap-2">
              {WINDOWS.map((w) => (
                <ToggleChip
                  key={w}
                  active={(f.publishWindows || []).includes(w)}
                  onClick={() => toggleIn(f.format, "publishWindows", w)}
                >
                  {w}
                </ToggleChip>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-[11.5px] text-muted-foreground">Platforms</p>
            <div className="flex flex-wrap gap-2">
              {PLATFORMS.map((p) => (
                <ToggleChip
                  key={p}
                  active={(f.platforms || []).includes(p)}
                  onClick={() => toggleIn(f.format, "platforms", p)}
                >
                  {p}
                </ToggleChip>
              ))}
            </div>
          </div>
        </div>
      ))}

      <p className="text-[12px] leading-relaxed text-muted-foreground">
        {formats.length
          ? `Roughly ${formats.reduce((sum, f) => sum + Number(f.videosPerWeek || 0), 0)} productions a week, published inside ${
              new Set(formats.flatMap((f) => f.publishWindows || [])).size
            } window(s).`
          : "No cadence yet."}
      </p>
    </div>
  );
}