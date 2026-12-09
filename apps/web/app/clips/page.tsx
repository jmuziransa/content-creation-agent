"use client";

import { useEffect, useRef, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi, timeAgo } from "@/lib/api";

// Clip Studio (user call): paste a YouTube link → the backend downloads the
// video + subtitles, analyzes the transcript, and cuts out multiple clip
// windows. Built for podcast repurposing: pick a link, wait, get shorts.
//
// QA round 2 (9 Dec 2026): the import form now keeps the URL after submit,
// failed imports show their real error and a Retry button, running jobs show
// progress stages, and a cookies.txt manager + direct video upload cover the
// "YouTube bot-checked this server" case.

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

export default function ClipsPage() {
  return <AuthGate><ClipStudio /></AuthGate>;
}

function ClipStudio() {
  const { data: toolStatus, refresh: refreshStatus } = useApi<any>("/api/clips/status");
  const { data: list, refresh, loading } = useApi<any>("/api/clips");
  const imports: any[] = list?.imports || [];

  const [url, setUrl] = useState("");
  const [count, setCount] = useState(5);
  const [minDur, setMinDur] = useState(15);
  const [maxDur, setMaxDur] = useState(60);
  const [variant, setVariant] = useState("vertical");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // the URL stays in the form after submit (QA round 2) — a failed import is
  // common with YouTube bot checks, and retyping the link was pure friction.
  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/clips", {
        method: "POST",
        body: JSON.stringify({ url, count, min_duration: minDur, max_duration: maxDur, variant })
      });
      refresh();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(false); }
  }

  // direct video file fallback — same job flow, minus yt-dlp
  async function uploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setErr(null);
    try {
      await api(`/api/clips/upload?count=${count}&min_duration=${minDur}&max_duration=${maxDur}&variant=${variant}`, {
        method: "POST",
        body: file,
        headers: { "content-type": "application/octet-stream", "x-filename": file.name }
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
          <span className={`chip ${toolStatus.ok ? "chip-ok" : "chip-error"}`}>
            {toolStatus.ok ? "yt-dlp + ffmpeg ready" : "clip tooling missing on server"}
          </span>
        )}
      </div>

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
        <p className="t-caption">loading…</p>
      ) : imports.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="t-body-md text-[#d9d9d9]">No imports yet — paste your first link above.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {imports.map(imp => (
            <ImportRow key={imp.id} imp={imp} onChanged={refresh} onPrefill={u => setUrl(u)} />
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

function ImportRow({ imp, onChanged, onPrefill }: { imp: any; onChanged: () => void; onPrefill: (url: string) => void }) {
  const processing = imp.status === "processing";
  const failed = imp.status === "failed";
  // failed rows open by default so the error is impossible to miss (QA round 2)
  const [open, setOpen] = useState(!processing && (imp.status === "ready" || failed));
  const { data, refresh } = useApi<any>(open ? `/api/clips/${imp.id}` : null);
  const pollRef = useRef<any>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!processing || !open) return;
    pollRef.current = setInterval(() => refresh(), 4000);
    return () => clearInterval(pollRef.current);
  }, [processing, open, refresh]);

  useEffect(() => {
    if (data?.status === "ready" || data?.status === "failed") {
      if (pollRef.current) clearInterval(pollRef.current);
      onChanged();
    }
  }, [data?.status]);

  const clips: any[] = data?.clips || [];
  const isVertical = imp.options?.variant === "vertical";
  const error = (imp.status === "failed" ? imp.error : null) || (data?.status === "failed" ? data.error : null);

  // retry: re-submit the same link + options as a fresh import
  async function retry() {
    setRetrying(true);
    try {
      await api("/api/clips", {
        method: "POST",
        body: JSON.stringify({
          url: imp.source_url,
          count: imp.options?.count ?? 5,
          min_duration: imp.options?.minDuration ?? 15,
          max_duration: imp.options?.maxDuration ?? 60,
          variant: imp.options?.variant ?? "source"
        })
      });
      onChanged();
    } catch { /* the row's own error line will show the new failure */ }
    finally { setRetrying(false); }
  }

  return (
    <div className="card overflow-hidden">
      <div className="p-5 flex items-center gap-4 flex-wrap">
        <button className="flex-1 text-left min-w-[220px]" onClick={() => setOpen(o => !o)}>
          <div className="t-body-md text-white">{imp.title || imp.source_url}</div>
          <div className="t-caption mt-1">
            {imp.channel_name ? `${imp.channel_name} · ` : ""}
            {imp.duration_seconds ? `${fmtDur(imp.duration_seconds)} source · ` : ""}
            {imp.clip_count ?? clips.length} clips · {timeAgo(imp.created_at)}
          </div>
          {/* the real error, right on the collapsed row (QA: "failed" alone
              gave no clue what to do about it) */}
          {failed && (
            <div className={`t-caption mt-1 ${open ? "" : "text-[#ff6b6b]"} max-w-2xl`} title={error || undefined}>
              {error ? <span className={open ? "" : "text-[#ff6b6b]"}>{error}</span> : "import failed"}
            </div>
          )}
        </button>
        <span className={`chip ${imp.status === "ready" ? "chip-ok" : failed ? "chip-error" : "chip-warn"}`}>
          {processing ? (STAGE_LABELS[imp.stage] || "extracting…") : imp.status}
        </span>
        {failed && imp.source_type !== "upload" && (
          <button className="btn-secondary" disabled={retrying} onClick={retry}>
            {retrying ? "Retrying…" : "Retry"}
          </button>
        )}
        <button className="btn-ghost" onClick={async () => {
          if (!confirm("Delete this import and its clips?")) return;
          await api(`/api/clips/${imp.id}`, { method: "DELETE" });
          onChanged();
        }}>Delete</button>
      </div>

      {open && (
        <div className="border-t border-[#35322d] p-5">
          {failed && (
            <div className="flex flex-wrap items-center gap-4">
              <p className="t-body-md text-[#ff6b6b] flex-1 min-w-[240px]">{error || "import failed"}</p>
              {imp.source_type !== "upload" && (
                <button className="btn-ghost" onClick={() => { onPrefill(imp.source_url); setOpen(false); }}>
                  Put link back in the form
                </button>
              )}
            </div>
          )}
          {processing && (
            <p className="t-body-md text-[#d9d9d9]">
              {STAGE_LABELS[imp.stage] || "Working — downloading video, reading subtitles, scoring moments and cutting clips…"}
            </p>
          )}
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
                    <div className="flex items-center justify-between gap-3">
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
                    <div className="flex gap-3 mt-3">
                      <a href={c.video_url || "#"} download className="btn-ghost" aria-disabled={!c.video_url}>Download</a>
                      {c.transcript_text && (
                        <button className="btn-ghost" onClick={() => navigator.clipboard?.writeText(c.transcript_text)}>
                          Copy text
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
