"use client";

import { cn } from "@/lib/utils";

export default function WizardProgress({ step, labels }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5" aria-hidden="true">
        {labels.map((label, i) => (
          <span
            key={label}
            className={cn(
              "h-[3px] flex-1 rounded-full transition-colors duration-300",
              i < step
                ? "bg-[hsl(var(--primary)/0.55)]"
                : i === step
                  ? "bg-[hsl(var(--primary))]"
                  : "bg-white/[0.07]",
            )}
          />
        ))}
      </div>
      <div className="flex items-baseline justify-between">
        <p className="text-[12px] text-muted-foreground">
          Step {step + 1} of {labels.length} ·{" "}
          <span className="text-foreground">{labels[step]}</span>
        </p>
        <p className="hidden text-[11px] text-muted-foreground sm:block">
          One decision per screen. Details stay folded away until you need them.
        </p>
      </div>
    </div>
  );
}