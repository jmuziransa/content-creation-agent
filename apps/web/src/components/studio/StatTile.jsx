"use client";

import { cn } from "@/lib/utils";

export default function StatTile({ label, value, hint, progress, tone = "primary", className }) {
  const bar =
    tone === "review"
      ? "bg-[hsl(var(--status-review))]"
      : tone === "failed"
        ? "bg-[hsl(var(--status-failed))]"
        : "bg-[hsl(var(--primary))]";
  return (
    <div className={cn("panel relative overflow-hidden p-4", className)}>
      <p className="label-caps">{label}</p>
      <p className="mt-3 font-heading text-[26px] font-semibold leading-none tracking-tight text-foreground num">
        {value}
      </p>
      {typeof progress === "number" && (
        <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
          <div
            className={cn("h-full rounded-full transition-[width] duration-500", bar)}
            style={{ width: `${Math.min(100, Math.max(2, progress))}%` }}
          />
        </div>
      )}
      {hint && <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}