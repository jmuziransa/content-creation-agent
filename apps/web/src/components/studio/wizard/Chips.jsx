"use client";

import { cn } from "@/lib/utils";

export function ToggleChip({ active, children, onClick, className }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-[12px] transition-colors duration-150",
        active
          ? "border-[hsl(var(--primary)/0.45)] bg-[hsl(var(--primary)/0.14)] text-[hsl(var(--primary))]"
          : "border-border bg-white/[0.02] text-muted-foreground hover:border-white/[0.16] hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Field({ label, hint, children, className }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-[12px] font-medium text-foreground">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[11.5px] leading-relaxed text-muted-foreground">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "h-9 w-full rounded-lg border border-border bg-white/[0.02] px-3 text-[13px] text-foreground placeholder:text-muted-foreground/60 focus:border-[hsl(var(--primary)/0.5)] focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary)/0.12)]";

export const textareaClass =
  "min-h-[84px] w-full rounded-lg border border-border bg-white/[0.02] px-3 py-2 text-[13px] leading-relaxed text-foreground placeholder:text-muted-foreground/60 focus:border-[hsl(var(--primary)/0.5)] focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary)/0.12)]";

export const selectClass =
  "h-9 w-full appearance-none rounded-lg border border-border bg-white/[0.02] px-3 text-[13px] text-foreground focus:border-[hsl(var(--primary)/0.5)] focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary)/0.12)]";