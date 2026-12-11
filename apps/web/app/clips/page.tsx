"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi, timeAgo } from "@/lib/api";
import { Skeleton, Empty } from "@/components/states";

// Clip Studio (user call): paste a YouTube link → the backend downloads the
// video + subtitles, analyzes the transcript, and cuts out multiple clip
// windows. Built for podcast repurposing: pick a link, wait, get shorts.
//
// QA round 2 (9 Dec 2026): the import form now keeps the URL after submit,
// failed imports show their real error and a Retry button, running jobs show
// progress stages, and a cookies.txt manager + direct video upload cover the
// "YouTube bot-checked this server" case.
//
// QA v4: stages are now a real progress bar — percent fill, stage stepper,
// elapsed time and clear success/failure end states. Progress lives in the
// DB (source_imports.stage), so it is still there after navigating away and
// back; the list polls every 4s while anything is running.

const STAGE_LABELS: Record<string, string> = {
  queued: "queued…",
  meta: "Fetching video info…",
  subs: "Reading subtitles…",
  download: "Downloading video…",
  probe: "Probing uploaded file…",
  analyse: "Scoring moments…",
  cut: "Cutting clips…",
  done: "Finishing up…"
};

// progress model: ordered stages + the % the bar shows when a stage begins
const URL_STAGES = ["queued", "meta", "subs", "download", "analyse", "cut", "done"];
const UPLOAD_STAGES = ["queued", "probe", "analyse", "cut", "done"];
const STAGE_PCT: Record<string, number> = {
  queued: 3, meta: 12, subs: 28, download: 55, probe: 40, analyse: 75, cut: 90, done: 100
};

export default function ClipsPage() {
  return <AuthGate><ClipStudio /></AuthGate>;
}

function ClipStudio() {
  const { data: toolStatus, refresh: refreshStatus } = useApi<any>("/api/clips/status");
  const { data: channelsData } = useApi<any>("/api/channels");
  const channels: any[] = useMemo(() => channelsData?.channels || [], [channelsData]);

  // Clip Studio is channel-scoped (audit CS-01): imports belong to a channel.
  // The selection sticks in localStorage; a single-channel studio never even
  // sees the selector logic — the first channel is the default.
  const [channelId, setChannelId] = useState<string>("");
  // deep link (?import=<id>, fired from a clip notification): find the
  // owning channel, switch to it and auto-open that import's row
  const [focusImport, setFocusImport] = useState<string | null>(null);
  const focusResolved = useRef(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("import");
    if (q) setFocusImport(q);
  }, []);
  useEffect(() => {
    if (channelId || !channels.length) return;
    const saved = typeof window !== "undefined" ? localStorage.getItem("cca.clips.channel") : null;
    const initial = channels.find(c => c.id === saved) ? saved : channels[0].id;
    setChannelId(initial);
  }, [channels, channelId]);
  useEffect(() => {
    if (!focusImport || focusResolved.current || !channels.length) return;
    focusResolved.current = true;
    (async () => {
      // the deep link carries only the import id — the import may live
      // under any channel, so look once and switch the studio to the
      // owning channel (the old code ignored ?import= entirely and the
      // "open →" affordance delivered nothing)
      for (const c of channels) {
        try {
          const r = await api(`/api/clips?channelId=${encodeURIComponent(c.id)}`);
          if ((r?.imports || []).some((i: any) => i.id === focusImport)) {
            setChannelId(c.id);
            localStorage.setItem("cca.clips.channel", c.id);
            return;
          }
        } catch { /* try the next channel */ }
      }
    })();
  }, [focusImport, channels]);

  const listPath = channelId ? `/api/clips?channelId=${encodeURIComponent(channelId)}` : null;
  const { data: list, refresh, loading } = useApi<any>(listPath);
  const imports: any[] = list?.imports || [];

  const [url, setUrl] = useState("");
  const [count, setCount] = useState(5);
  const [minDur, setMinDur] = useState(15);
  const [maxDur, setMaxDur] = useState(60);
  const [variant, setVariant] = useState("vertical");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // poll the list while anything is running — pauses when the tab is hidden
  // (audit WE-02: an idle tab used to fire ~21,600 requests/day), stops
  // when nothing is processing
  const anyRunning = imports.some(i => ["queued", "processing"].includes(i.status));
  useEffect(() => {
    if (!anyRunning || !channelId) return;
    const t = setInterval(() => { if (!document.hidden) refresh(); }, 4000);
    return () => clearInterval(t);
  }, [anyRunning, channelId, refresh]);

  // the URL stays in the form after submit (QA round 2) — a failed import is
  // common with YouTube bot checks, and retyping the link was pure friction.
  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/clips", {
        method: "POST",
        body: JSON.stringify({ url, channelId, count, min_duration: minDur, max_duration: maxDur, variant })
      });
      refresh();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(false); }
  }

  // direct video file fallback — same job flow, minus yt-dlp.
  // Options ride in x-clip-* headers (audit CS-05: query strings end up in
  // every proxy's access log).
  async function uploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setErr(null);
    try {
      await api(`/api/clips/upload?channelId=${encodeURIComponent(channelId)}`, {
        method: "POST",
        body: file,
        headers: {
          "content-type": "application/octet-stream",
          "x-filename": file.name,
          "x-clip-count": String(count),
          "x-clip-min-duration": String(minDur),
          "x-clip-max-duration": String(maxDur),
          "x-clip-variant": variant
        }
      });
      refresh();
    } catch (e: any) {
      setErr(e.message);
    } finally { setUploading(false); }
  }

  return (
    <main className="max-w-5xl mx-auto px-6 py-10">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <h1 className="t-heading-lg">Clip Studio</h1>
          <p className="t-body-md text-[#8a8781] mt-1">
            Paste a YouTube or podcast link — we pull the video + subtitles, find the strongest moments, and cut multiple clips.
          </p>
        </div>
        {toolStatus && (
          <span
            className={`chip ${toolStatus.ok ? "chip-ok" : toolStatus.ytdlp?.ok ? "chip-warn" : "chip-error"}`}
            title={toolStatus.egressNote || undefined}
          >
            {toolStatus.ok
              ? "yt-dlp + ffmpeg ready"
              : toolStatus.ytdlp?.ok
                ? "ffmpeg ok · URL imports need yt-dlp — uploads still work"
                : "clip tooling missing on server"}
          </span>
        )}
      </div>

      {/* channel scope: imports belong to a channel (audit CS-01) */}
      {channels.length > 1 && (
        <div className="flex items-center gap-3 mt-6">
          <label className="t-caption">Channel</label>
          <select
            className="input"
            value={channelId}
            onChange={e => {
              setChannelId(e.target.value);
              localStorage.setItem("cca.clips.channel", e.target.value);
            }}
          >
            {channels.map((c: any) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <span className="t-caption text-[#8a8781]">imports are per-channel</span>
        </div>
      )}

      {/* ── import form ─────────────────────────────────────────────── */}
      <div className="card p-6 mt-8">
        <label className="t-caption block">Video link</label>
        <div className="flex gap-3 mt-2 flex-wrap">
          <input
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=…"
            className="input flex-1 min-w-[260px]"
            onKeyDown={e => { if (e.key === "Enter" && url) submit(); }}
          />
          <button className="btn-primary" disabled={busy || !url} onClick={submit}>
            {busy ? "Starting…" : "Extract clips"}
          </button>
        </div>

        <div className="grid sm:grid-cols-4 gap-4 mt-5">
          <div>
            <label className="t-caption block">Clips</label>
            <input type="number" min={1} max={10} value={count}
              onChange={e => setCount(Number(e.target.value))} className="input mt-1 w-full" />
          </div>
          <div>
            <label className="t-caption block">Min length (s)</label>
            <input type="number" min={5} max={120} value={minDur}
              onChange={e => setMinDur(Number(e.target.value))} className="input mt-1 w-full" />
          </div>
          <div>
            <label className="t-caption block">Max length (s)</label>
            <input type="number" min={10} max={180} value={maxDur}
              onChange={e => setMaxDur(Number(e.target.value))} className="input mt-1 w-full" />
          </div>
          <div>
            <label className="t-caption block">Output</label>
            <select value={variant} onChange={e => setVariant(e.target.value)} className="input mt-1 w-full">
              <option value="vertical">9:16 vertical (blurred pad)</option>
              <option value="source">Keep source aspect</option>
            </select>
          </div>
        </div>

        {err && <p className="t-body-md text-[#ff6b6b] mt-4">{err}</p>}

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mt-5 pt-5 border-t border-[#35322d]">
          {/* YouTube cookies: upload / status / clear */}
          <CookiesManager status={toolStatus?.cookies} onChanged={refreshStatus} />
          <span className="text-[#4d4a46]">|</span>
          {/* direct upload fallback */}
          <label className="cursor-pointer">
            <input type="file" accept="video/mp4,video/webm,video/quicktime,video/x-matroska" className="hidden"
              onChange={uploadFile} disabled={uploading} />
            <span className="t-body-md text-[#d9d9d9] hover:text-white">
              {uploading ? "Uploading…" : "⬆ or upload a video file"}
              <span className="t-caption text-[#8a8781] ml-2">(bypasses YouTube entirely)</span>
            </span>
          </label>
        </div>

        <p className="t-caption mt-4">
          Downloading + analysis runs in the background — a 30-minute podcast usually finishes in 2–5 minutes.
          Subtitle analysis scores hooks, questions, numbers and pace (openshorts/ApcH-style moment detection).
          If YouTube bot-checks this server, upload a cookies.txt export above, retry with it in place, or
          upload the video file directly.
        </p>
      </div>

      {/* ── imports ─────────────────────────────────────────────────── */}
      <h2 className="t-heading-md mt-10 mb-4">Imports</h2>
      {loading && imports.length === 0 ? (
        <div className="card p-6"><Skeleton rows={4} /></div>
      ) : imports.length === 0 ? (
        err ? (
          // a failed import submit with nothing in the list yet — the form
          // above shows the details; this is just the empty state's context
          <div className="card p-10 text-center">
            <p className="t-body-md text-[#d9d9d9]">No imports yet — paste your first link above.</p>
          </div>
        ) : (
          <Empty
            title="No imports yet"
            hint="Paste a YouTube link above, or upload a video file when YouTube bot-checks this server."
          />
        )
      ) : (
        <div className="flex flex-col gap-4">
          {imports.map(imp => (
            <ImportRow key={imp.id} imp={imp} channelId={channelId}
              defaultOpen={imp.id === focusImport}
              onChanged={refresh} onPrefill={u => setUrl(u)} />
          ))}
        </div>
      )}
    </main>
  );
}

/* ── cookies.txt manager: status chip + upload + remove ─────────────── */

function CookiesManager({ status, onChanged }: { status: any; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setErr(null);
    try {
      await api("/api/clips/cookies", {
        method: "POST",
        body: file,
        headers: { "content-type": "application/octet-stream" }
      });
      onChanged();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/clips/cookies", { method: "DELETE" });
      onChanged();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(false); }
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className={`inline-block w-2 h-2 rounded-full ${status?.present ? "bg-[#9bd94e]" : "bg-[#4d4a46]"}`} />
      <span className="t-caption">
        YouTube cookies:{" "}
        {status?.present ? (
          <span className="text-[#9bd94e]">
            in place{status.updatedAt ? ` · uploaded ${timeAgo(status.updatedAt)}` : ""}
          </span>
        ) : (
          <span className="text-[#8a8781]">none — needed if YouTube bot-checks this server</span>
        )}
      </span>
      <input ref={inputRef} type="file" accept=".txt" className="hidden" onChange={upload} disabled={busy} />
      <button className="chip cursor-pointer" disabled={busy}
        onClick={() => status?.present ? remove() : inputRef.current?.click()}>
        {busy ? "…" : status?.present ? "remove" : "upload cookies.txt"}
      </button>
      {err && <span className="t-caption text-[#ff6b6b]">{err}</span>}
    </div>
  );
}

function ImportRow({ imp, channelId, onChanged, onPrefill, defaultOpen }: {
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
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!processing || !open) return;
    const t = setInterval(() => { if (!document.hidden) refresh(); }, 4000);
    return () => clearInterval(t);
  }, [processing, open, refresh]);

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

  // copy with a fallback for non-secure origins (LAN testing over plain
  // http:// has no navigator.clipboard — the old optional chaining turned
  // the click into a silent no-op, audit CS-U3)
  async function copyText(text: string) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      setCopied("copied");
    } catch {
      setCopied("copy failed — select the text manually");
    }
    setTimeout(() => setCopied(null), 2500);
  }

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
            <div className={`t-caption mt-1 ${open ? "" : "text-[#ff6b5e]"} max-w-2xl`} title={error || undefined}>
              {error ? <span className={open ? "" : "text-[#ff6b5e]"}>{error}</span> : "import failed"}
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
        <div className="border-t border-[#35322d] p-5">
          {failed && (
            <div className="flex flex-wrap items-center gap-4">
              <p className="t-body-md text-[#ff6b5e] flex-1 min-w-[240px]">{error || "import failed"}</p>
              {imp.source_type !== "upload" && (
                <button className="btn-ghost" onClick={() => { onPrefill(imp.source_url); setOpen(false); }}>
                  Put link back in the form
                </button>
              )}
            </div>
          )}
          {retryErr && <p className="t-body-md text-[#ff6b5e] mt-2">Retry failed: {retryErr}</p>}
          {(processing || queued) && <JobProgress imp={imp} />}
          {imp.status === "partial" && (
            <div className="flex items-center gap-3">
              <span className="chip chip-warn">partial</span>
              <span className="t-caption text-[#e8b35a]">
                {imp.clip_count} clip{imp.clip_count === 1 ? "" : "s"} cut — {imp.clip_failures} window{imp.clip_failures === 1 ? "" : "s"} could not be cut from this source
              </span>
            </div>
          )}
          {done && imp.status === "ready" && (
            <div className="flex items-center gap-3">
              <span className="inline-block w-40 h-2.5 rounded-full bg-[#9bd94e] overflow-hidden">
                <span className="block h-full w-full" />
              </span>
              <span className="t-caption text-[#9bd94e]">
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
                      <span className="mono text-[10px] text-[#ccff00]">#{i + 1} · score {Number(c.score).toFixed(1)}</span>
                      <span className="mono text-[10px] text-[#8a8781]">
                        {fmtDur(Number(c.start_seconds))}–{fmtDur(Number(c.end_seconds))} · {fmtDur(Number(c.duration_seconds))}
                      </span>
                    </div>
                    {c.hook_reason && <p className="t-caption mt-2">{c.hook_reason}</p>}
                    {c.transcript_text && (
                      <details className="mt-2">
                        <summary className="t-caption cursor-pointer text-[#8a8781]">transcript</summary>
                        <p className="t-caption mt-1 max-h-32 overflow-y-auto">{c.transcript_text}</p>
                      </details>
                    )}
                    <div className="flex gap-3 mt-3 items-center">
                      <a href={c.video_url || "#"} download className="btn-ghost" aria-disabled={!c.video_url}>Download</a>
                      {c.transcript_text && (
                        <button className="btn-ghost" onClick={() => copyText(c.transcript_text)}>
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

function fmtDur(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m ? `${m}:${String(sec).padStart(2, "0")}` : `${sec}s`;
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
        <span className="t-body-md text-[#d9d9d9]">
          {failed ? "Failed" : done ? "Done" : `Stage ${idx + 1}/${stages.length} — ${STAGE_LABELS[imp.stage] || "working…"}`}
        </span>
        <span className="t-caption">{done ? "" : `${elapsedLabel} elapsed`}</span>
      </div>
      <div className="h-2.5 rounded-full bg-[#1c180d] overflow-hidden" role="progressbar"
        aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="import progress">
        <div className={`h-full rounded-full transition-all duration-700 ${failed ? "bg-[#ff6b5e]" : done ? "bg-[#9bd94e]" : "clip-progress-running"}`}
          style={{ width: `${failed ? Math.max(pct, 10) : pct}%` }} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
        {stages.map((s, i) => {
          const state =
            i < idx ? "done" :
            i === idx ? (failed ? "failed" : "active") : "todo";
          return (
            <span key={s} className={`t-caption flex items-center gap-1.5 ${state === "todo" ? "text-[#4d4a46]" : state === "failed" ? "text-[#ff6b5e]" : state === "active" ? "text-[#ccff00]" : "text-[#8a8781]"}`}>
              <span className={`inline-block w-1.5 h-1.5 rounded-full ${state === "done" ? "bg-[#9bd94e]" : state === "active" ? "bg-[#ccff00] animate-pulse" : state === "failed" ? "bg-[#ff6b5e]" : "bg-[#4d4a46]"}`} />
              {SHORT_STAGE[s] || s}
            </span>
          );
        })}
      </div>
    </div>
  );
}

const SHORT_STAGE: Record<string, string> = {
  queued: "queued", meta: "info", subs: "subtitles", download: "download",
  probe: "probe", analyse: "analyse", cut: "cut", done: "done"
};
