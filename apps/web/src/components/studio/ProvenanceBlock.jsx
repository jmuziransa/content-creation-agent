"use client";

import { Link } from "@/lib/nav";
import { Scissors } from "lucide-react";
import { modeOf } from "@/lib/studio/selectors";

export default function ProvenanceBlock({ production }) {
  const p = production.provenance || {};
  const isClip = p.source === "clip";

  return (
    <div>
      <p className="label-caps mb-2">Provenance</p>
      <dl className="space-y-2 text-[12.5px]">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted-foreground">Source</dt>
          <dd className="text-foreground">{isClip ? "Clip Studio import" : "Idea generator"}</dd>
        </div>
        {isClip && (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="shrink-0 text-muted-foreground">Video</dt>
              <dd className="truncate text-right text-foreground">{p.importTitle}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">Cut</dt>
              <dd className="num text-foreground">
                {fmtClock(p.startSeconds)} → {fmtClock(p.endSeconds)}
              </dd>
            </div>
            <Link
              to="/clips"
              className="mt-1 inline-flex items-center gap-1.5 text-[11.5px] text-[hsl(var(--primary))] hover:underline"
            >
              <Scissors className="h-3 w-3" />
              Open in Clip Studio
            </Link>
          </>
        )}
        {!isClip && p.topic && (
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">Topic</dt>
            <dd className="text-right text-foreground">{p.topic}</dd>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted-foreground">Engine</dt>
          <dd className="text-right text-foreground">
            {modeOf(production.modeId)} · {production.engineId}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function fmtClock(seconds) {
  const s = Math.round(Number(seconds) || 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}