"use client";

import { useEffect, useState } from "react";
import { api, useApi, usePollSubscription, timeAgo } from "@/lib/api";
import { useCopy } from "@/components/states";
import { STAGE_LABELS, URL_STAGES, UPLOAD_STAGES, STAGE_PCT, SHORT_STAGE, fmtDur } from "./stages";

// One import in the Clip Studio list: status, live progress, the clips it
// produced, and the actions (retry / stop / delete / copy transcript).
//
// Audit CS-U4: extracted from the 637-line page. Audit WE-04: the
// copy-to-clipboard now uses the shared `useCopy` hook (the old inline
// version silently did nothing on a plain-http LAN origin).

export function ImportRow({ imp, channelId, onChanged, onPrefill, defaultOpen }: {
  imp: any; channelId: string; onChanged: () => void; onPrefill: (url: string) => void; defaultOpen?: boolean;
}) {
  const processing = imp.status === "processing";
  const queued = imp.status === "queued";
  const failed = imp.status === "failed";
  const done = imp.status === "ready" || imp.status === "partial";
  // QA v4: progress must be visible the moment a job starts — rows open by
  // default (processing shows the live bar, failed shows the error, ready
  // shows the clips); collapse is one click away. A deep-linked import
  // (notification "?import=<id>") forces its row open even after the
  // channel switch above remounts the list.
  const [open, setOpen] = useState(defaultOpen ?? true);
  const detailPath = channelId ? `/api/clips/${imp.id}?channelId=${encodeURIComponent(channelId)}` : null;
  const { data, refresh } = useApi<any>(open ? detailPath : null);
  const [retrying, setRetrying] = useState(false);
  const [retryErr, setRetryErr] = useState<string | null>(null);
  const { copy, copied } = useCopy();

  // only poll the open import while it is actually processing (shared timer)
  usePollSubscription(detailPath, processing && open ? 4000 : 0, refresh);

  useEffect(() => {
    if (data && ["ready", "failed", "partial", "cancelled"].includes(data.status)) {
      onChanged();
    }
  }, [data?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const clips: any[] = data?.clips || [];
  const isVertical = imp.options?.variant === "vertical";
  const error = (imp.status === "failed" ? imp.error : null) || (data?.status === "failed" ? data.error : null);

  const STATUS_LABEL: Record<string, string> = { partial: "partial", cancelled: "cancelled", queued: "queued…" };
  const STATUS_CHIP: Record<string, string> = {
    ready: "chip-ok", partial: "chip-warn", cancelled: "chip-warn",
    failed: "chip-error", queued: "chip-warn"
  };

  // retry: re-submit the same link + options as a fresh import.
  // An upload cannot be retried (the file was not kept) — the retry button
  // is hidden for uploads and this path stays URL-only. Errors are never
  // swallowed (audit CS-U2): a silent catch made the button look dead.
  async function retry() {
    setRetrying(true);
    setRetryErr(null);
    try {
      await api("/api/clips", {
        method: "POST",
        body: JSON.stringify({
          url: imp.source_url,
          channelId,
          count: imp.options?.count ?? 5,
          min_duration: imp.options?.minDuration ?? 15,
          max_duration: imp.options?.maxDuration ?? 60,
          variant: imp.options?.variant ?? "source"
        })
      });
      onChanged();
    } catch (e: any) {
      setRetryErr(e.message);
    } finally { setRetrying(false); }
  }

  async function cancel() {
    try {
      await api(`/api/clips/${imp.id}/cancel?channelId=${encodeURIComponent(channelId)}`, {
        method: "POST", body: JSON.stringify({ channelId })
      });
      refresh();
      onChanged();
    } catch { /* the next poll shows the real state */ }
  }

  async function remove() {
    await api(`/api/clips/${imp.id}?channelId=${encodeURIComponent(channelId)}`, { method: "DELETE" });
    onChanged();
  }

  return (
    <div className="card overflow-hidden">
      <div className="p-5 flex items-center gap-4 flex-wrap">
        <button className="flex-1 text-left min-w-[220px]" onClick={() => setOpen(o => !o)}>
          <div className="t-body-md text-white">{imp.title || imp.original_name || imp.source_url}</div>
          <div className="t-caption mt-1">
            {imp.channel_name ? `${imp.channel_name} · ` : ""}
            {imp.duration_seconds ? `${fmtDur(imp.duration_seconds)} source · ` : ""}
            {imp.clip_count ?? clips.length} clips
            {imp.clip_failures ? ` · ${imp.clip_failures} failed to cut` : ""} · {timeAgo(imp.created_at)}
          </div>
          {/* the real error, right on the collapsed row (QA: "failed" alone
              gave no clue what to do about it) */}
          {(failed || error) && (
            <div className={`t-caption mt-1 ${open ? "" : "text-error"} max-w-2xl`} title={error || undefined}>
              {error ? <span className={open ? "" : "text-error"}>{error}</span> : "import failed"}
            </div>
          )}
        </button>
        <span className={`chip ${STATUS_CHIP[imp.status] || "chip-warn"}`}>
          {processing || queued ? (STAGE_LABELS[imp.stage] || "extracting…") : STATUS_LABEL[imp.status] || imp.status}
        </span>
        {failed && imp.source_type !== "upload" && (
          <button className="btn-secondary" disabled={retrying} onClick={retry}>
            {retrying ? "Retrying…" : "Retry"}
          </button>
        )}
        {(processing || queued) && (
          <button className="btn-ghost" onClick={cancel}>Stop</button>
        )}
        <button className="btn-ghost" onClick={async () => {
          if (!confirm("Delete this import and its clips?")) return;
          await remove();
        }}>Delete</button>
      </div>

      {open && (
        <div className="border-t border-hairline p-5">
          {failed && (
            <div className="flex flex-wrap items-center gap-4">
              <p className="t-body-md text-error flex-1 min-w-[240px]">{error || "import failed"}</p>
              {imp.source_type !== "upload" && (
                <button className="btn-ghost" onClick={() => { onPrefill(imp.source_url); setOpen(false); }}>
                  Put link back in the form
                </button>
              )}
            </div>
          )}
          {retryErr && <p role="alert" className="t-body-md text-error mt-2">Retry failed: {retryErr}</p>}
          {(processing || queued) && <JobProgress imp={imp} />}
          {imp.status === "partial" && (
            <div className="flex items-center gap-3">
              <span className="chip chip-warn">partial</span>
              <span className="t-caption text-warn">
                {imp.clip_count} clip{imp.clip_count === 1 ? "" : "s"} cut — {imp.clip_failures} window{imp.clip_failures === 1 ? "" : "s"} could not be cut from this source
              </span>
            </div>
          )}
          {done && imp.status === "ready" && (
            <div className="flex items-center gap-3">
              <span className="inline-block w-40 h-2.5 rounded-full bg-ok overflow-hidden">
                <span className="block h-full w-full" />
              </span>
              <span className="t-caption text-ok">
                done · {data?.clips?.length ?? imp.clip_count ?? 0} clips cut
              </span>
            </div>
          )}
          {failed && <JobProgress imp={imp} />}
          {clips.length > 0 && (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {clips.map((c: any, i: number) => (
                <div key={c.id} className="tile overflow-hidden">
                  <div className={`bg-black grid place-items-center ${isVertical ? "py-4" : ""}`}>
                    {c.video_url ? (
                      <video
                        controls
                        preload="metadata"
                        src={c.video_url}
                        poster={c.thumbnail_url || undefined}
                        className={isVertical ? "h-[320px] w-auto max-w-full" : "w-full"}
                      />
                    ) : (
                      <div className="aspect-video grid place-items-center t-caption w-full">rendering…</div>
                    )}
                  </div>
                  <div className="p-4">
                    {c.title && <p className="t-body-md text-white leading-snug">{c.title}</p>}
                    <div className="flex items-center justify-between gap-3 mt-1">
                      <span className="mono text-[10px] text-primary">#{i + 1} · score {Number(c.score).toFixed(1)}</span>
                      <span className="mono text-[10px] text-ink-subdued">
                        {fmtDur(Number(c.start_seconds))}–{fmtDur(Number(c.end_seconds))} · {fmtDur(Number(c.duration_seconds))}
                      </span>
                    </div>
                    {c.hook_reason && <p className="t-caption mt-2">{c.hook_reason}</p>}
                    {c.transcript_text && (
                      <details className="mt-2">
                        <summary className="t-caption cursor-pointer text-ink-subdued">transcript</summary>
                        <p className="t-caption mt-1 max-h-32 overflow-y-auto">{c.transcript_text}</p>
                      </details>
                    )}
                    <div className="flex gap-3 mt-3 items-center">
                      <a href={c.video_url || "#"} download className="btn-ghost" aria-disabled={!c.video_url}>Download</a>
                      {c.transcript_text && (
                        <button className="btn-ghost" onClick={() => copy(c.transcript_text)}>
                          {copied || "Copy text"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── real progress bar for a running (or just-finished) job (QA v4) ────
   Percent per stage + stepper + elapsed. Stage lives in the DB, so this
   renders identically after navigating away and back. */

function JobProgress({ imp }: { imp: any }) {
  const stages = imp.source_type === "upload" ? UPLOAD_STAGES : URL_STAGES;
  const idx = Math.max(0, stages.indexOf(imp.stage || "queued"));
  const pct = STAGE_PCT[imp.stage] ?? 3;

  // elapsed ticks once a second while the job runs
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const elapsed = Math.max(0, Math.floor((now - new Date(imp.created_at).getTime()) / 1000));
  const elapsedLabel = elapsed >= 60 ? `${Math.floor(elapsed / 60)}m ${elapsed % 60}s` : `${elapsed}s`;

  const done = imp.status === "ready";
  const failed = imp.status === "failed";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <span className="t-body-md text-on-canvas-subdued">
          {failed ? "Failed" : done ? "Done" : `Stage ${idx + 1}/${stages.length} — ${STAGE_LABELS[imp.stage] || "working…"}`}
        </span>
        <span className="t-caption">{done ? "" : `${elapsedLabel} elapsed`}</span>
      </div>
      <div className="h-2.5 rounded-full bg-canvas-deep overflow-hidden" role="progressbar"
        aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="import progress">
        <div className={`h-full rounded-full transition-all duration-700 ${failed ? "bg-error" : done ? "bg-ok" : "clip-progress-running"}`}
          style={{ width: `${failed ? Math.max(pct, 10) : pct}%` }} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
        {stages.map((s, i) => {
          const state =
            i < idx ? "done" :
            i === idx ? (failed ? "failed" : "active") : "todo";
          return (
            <span key={s} className={`t-caption flex items-center gap-1.5 ${state === "todo" ? "text-hairline-warm" : state === "failed" ? "text-error" : state === "active" ? "text-primary" : "text-ink-subdued"}`}>
              <span role="img" aria-label={state} className={`inline-block w-1.5 h-1.5 rounded-full ${state === "done" ? "bg-ok" : state === "active" ? "bg-primary animate-pulse" : state === "failed" ? "bg-error" : "bg-hairline-warm"}`} />
              {SHORT_STAGE[s] || s}
            </span>
          );
        })}
      </div>
    </div>
  );
}
