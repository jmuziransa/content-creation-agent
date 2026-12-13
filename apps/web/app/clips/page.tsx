"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi, usePollSubscription } from "@/lib/api";
import { Skeleton, Empty } from "@/components/states";
import { CookiesManager } from "@/components/clips/cookies-manager";
import { ImportRow } from "@/components/clips/import-row";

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

export default function ClipsPage() {
  return <AuthGate><ClipStudio /></AuthGate>;
}

function ClipStudio() {
  const { data: channelsData } = useApi<any>("/api/channels");
  const channels: any[] = useMemo(() => channelsData?.channels || [], [channelsData]);

  // Clip Studio is channel-scoped (audit CS-01): imports belong to a channel.
  // The selection sticks in localStorage; a single-channel studio never even
  // sees the selector logic — the first channel is the default.
  const [channelId, setChannelId] = useState<string>("");
  const statusPath = channelId ? `/api/clips/status?channelId=${encodeURIComponent(channelId)}` : null;
  const { data: toolStatus, refresh: refreshStatus } = useApi<any>(statusPath);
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

  // poll the list while anything is running — one shared interval per data
  // key, paused when the tab is hidden (audit WE-02: an idle tab used to
  // fire ~21,600 requests/day), unsubscribed when nothing is processing
  const runningCount = imports.filter(i => ["queued", "processing"].includes(i.status)).length;
  const anyRunning = runningCount > 0;
  usePollSubscription(listPath, anyRunning ? 4000 : 0, refresh);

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
          <p className="t-body-md text-ink-subdued mt-1">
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
          <span className="t-caption text-ink-subdued">imports are per-channel</span>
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
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? "clip-import-error" : undefined}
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

        {err && <p id="clip-import-error" role="alert" className="t-body-md text-error mt-4">{err}</p>}

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mt-5 pt-5 border-t border-hairline">
          {/* YouTube cookies: upload / status / clear */}
          <CookiesManager channelId={channelId} status={toolStatus?.cookies} onChanged={refreshStatus} />
          <span className="text-hairline-warm">|</span>
          {/* direct upload fallback */}
          <label className="cursor-pointer">
            <input type="file" accept="video/mp4,video/webm,video/quicktime,video/x-matroska" className="hidden"
              onChange={uploadFile} disabled={uploading} />
            <span className="t-body-md text-on-canvas-subdued hover:text-white">
              {uploading ? "Uploading…" : "⬆ or upload a video file"}
              <span className="t-caption text-ink-subdued ml-2">(bypasses YouTube entirely)</span>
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
      {/* audit WE-06: the list refreshes every 4 s while jobs run. Without a
          live region a screen-reader user gets no word that anything moved,
          so the counts are announced — only when they actually change. */}
      <p role="status" aria-live="polite" className="sr-only">
        {runningCount > 0
          ? `${runningCount} import${runningCount === 1 ? "" : "s"} processing, ${imports.length} total`
          : `${imports.length} import${imports.length === 1 ? "" : "s"}`}
      </p>
      {loading && imports.length === 0 ? (
        <div className="card p-6"><Skeleton rows={4} /></div>
      ) : imports.length === 0 ? (
        err ? (
          // a failed import submit with nothing in the list yet — the form
          // above shows the details; this is just the empty state's context
          <div className="card p-10 text-center">
            <p className="t-body-md text-on-canvas-subdued">No imports yet — paste your first link above.</p>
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
