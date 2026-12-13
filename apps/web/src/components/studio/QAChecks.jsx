"use client";

import { cn } from "@/lib/utils";

const TONE = {
  pass: "bg-[hsl(var(--status-live))]",
  warn: "bg-[hsl(var(--status-review))]",
  fail: "bg-[hsl(var(--status-failed))]",
};

export default function QAChecks({ checks = [], score }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="label-caps">Quality checks</p>
        <span className="num text-[11px] text-muted-foreground">score {Math.round((score || 0) * 100)}</span>
      </div>
      <ul className="divide-y divide-border/60">
        {checks.map((check) => (
          <li key={check.key} className="flex items-start gap-2.5 py-2">
            <span className={cn("mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full", TONE[check.status] || TONE.pass)} />
            <div className="min-w-0">
              <p className="text-[12.5px] text-foreground">{check.label}</p>
              {check.detail && (
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{check.detail}</p>
              )}
            </div>
            <span className="ml-auto shrink-0 text-[10.5px] uppercase tracking-wider text-muted-foreground">
              {check.status}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}