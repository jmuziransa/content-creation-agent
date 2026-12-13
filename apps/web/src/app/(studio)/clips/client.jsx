"use client";

import { useState } from "react";
import { Link } from "@/lib/nav";
import { ArrowUpRight, Scissors, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import StatusPill from "@/components/studio/StatusPill";
import { Field, inputClass, selectClass } from "@/components/studio/wizard/Chips";
import { useStudio } from "@/lib/studio/StudioProvider";
import { fmtDate, fmtDateTime, fmtDuration } from "@/lib/studio/format";
import { channelOf } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

const INGEST_STAGES = ["Ingest", "Transcribe", "Score", "Cut", "Package"];

function ClipStudioPage() {
  const { state, startImport, uploadClip, activeChannelId } = useStudio();
  const [url, setUrl] = useState("");
  const [cuts, setCuts] = useState(5);
  const [fileMode, setFileMode] = useState(false);
  const [file, setFile] = useState(null);
  const clipsChannels = state.channels.filter((c) => c.modeId === "clips");
  const defaultChannel =
    activeChannelId !== "all" && channelOf(state, activeChannelId)?.modeId === "clips"
      ? activeChannelId
      : clipsChannels[0]?.id || state.channels[0]?.id;
  const [channelId, setChannelId] = useState(defaultChannel);

  const submit = (e) => {
    e.preventDefault();
    if (fileMode) {
      if (!file) return;
      uploadClip({ file, cuts, channelId });
      setFile(null);
      toast.success("Upload started", {
        description: "Streaming the file in, then scoring cuts. Results land in review.",
      });
      return;
    }
    if (!url.trim()) return;
    startImport({ url: url.trim(), cuts, channelId });
    setUrl("");
    toast.success("Import started", {
      description: "Transcribing the source, then scoring cuts. Results land in review.",
    });
  };

  const processing = state.imports.filter((i) => i.status === "processing");
  const ready = state.imports.filter((i) => i.status === "ready");

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Repurposing"
        title="Clip Studio"
        description="Import a long video. Cuts are transcribed, scored and QA-checked, then every promoted cut becomes a reviewable production with provenance back to the source."
      />

      <form onSubmit={submit} className="panel p-5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[hsl(var(--primary)/0.14)]">
            <Upload className="h-3.5 w-3.5 text-[hsl(var(--primary))]" />
          </span>
          <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Import a source video</h2>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_150px_170px]">
          {fileMode ? (
            <Field label="Video file" hint="mp4, mov, webm or mkv — streamed straight into the import.">
              <input
                type="file"
                accept="video/mp4,video/quicktime,video/webm,video/x-matroska"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-border bg-white/[0.03] px-3 py-2.5 text-[13px] text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-[hsl(var(--primary)/0.14)] file:px-2.5 file:py-1.5 file:text-[12px] file:text-[hsl(var(--primary))]"
              />
            </Field>
          ) : (
            <Field label="Video URL">
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=…"
                className={inputClass}
              />
            </Field>
          )}
          <Field label="Cuts">
            <select value={cuts} onChange={(e) => setCuts(Number(e.target.value))} className={selectClass}>
              {[3, 5, 8].map((n) => (
                <option key={n} value={n} className="bg-[#14161a]">
                  {n} cuts
                </option>
              ))}
            </select>
          </Field>
          <Field label="Channel">
            <select value={channelId} onChange={(e) => setChannelId(e.target.value)} className={selectClass}>
              {clipsChannels.map((c) => (
                <option key={c.id} value={c.id} className="bg-[#14161a]">
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11.5px] text-muted-foreground">
            {fileMode
              ? "The file streams straight to the import — no URL needed. Cut length and aspect come from the channel's short format."
              : "Cut length and aspect come from the channel's short format — the import only decides which video and how many cuts."}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-[12px] text-muted-foreground"
              onClick={() => { setFileMode((v) => !v); setFile(null); setUrl(""); }}
            >
              {fileMode ? "Paste a link instead" : "Upload a file instead"}
            </Button>
            <Button type="submit" size="sm" className="h-9 gap-1.5" disabled={fileMode ? !file : !url.trim()}>
              <Scissors className="h-3.5 w-3.5" />
              {fileMode ? "Start upload" : "Start import"}
            </Button>
          </div>
        </div>
      </form>

      {processing.length > 0 && (
        <section>
          <h2 className="mb-3 font-heading text-[15px] font-semibold tracking-[-0.01em]">Processing</h2>
          <div className="space-y-3">
            {processing.map((imp) => (
              <div key={imp.id} className="panel p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-foreground">{imp.title}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground num">
                      {imp.cuts} cuts · {fmtDuration(imp.durationSeconds)} source · started {fmtDateTime(imp.createdAt)}
                    </p>
                  </div>
                  <StatusPill status="processing" />
                </div>
                <div className="mt-4 flex items-center gap-1.5">
                  {INGEST_STAGES.map((stage, i) => {
                    const done = i < imp.stageIndex;
                    const active = i === imp.stageIndex;
                    return (
                      <div key={stage} className="flex-1">
                        <div
                          className={cn(
                            "h-[3px] rounded-full transition-colors duration-500",
                            done
                              ? "bg-[hsl(var(--status-live)/0.6)]"
                              : active
                                ? "bg-[hsl(var(--status-publishing))]"
                                : "bg-white/[0.08]",
                          )}
                        />
                        <p
                          className={cn(
                            "mt-1.5 text-[10px]",
                            active ? "text-foreground" : "text-muted-foreground",
                          )}
                        >
                          {stage}
                        </p>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 num text-[10.5px] text-muted-foreground">
                  {INGEST_STAGES[Math.min(imp.stageIndex, 4)]} · {imp.progress}%
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 font-heading text-[15px] font-semibold tracking-[-0.01em]">Imported sources</h2>
        {ready.length === 0 ? (
          <EmptyState
            icon={Scissors}
            title="No sources imported yet"
            body="Paste a link above. The first import takes a few moments to transcribe and score."
          />
        ) : (
          <div className="space-y-5">
            {ready.map((imp) => {
              const clips = state.clips.filter((c) => c.importId === imp.id);
              return (
                <div key={imp.id} className="panel overflow-hidden">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-4 py-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-[13.5px] font-medium text-foreground">{imp.title}</p>
                        <StatusPill status="ready" />
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground num">
                        {imp.channelName} · {fmtDuration(imp.durationSeconds)} · {clips.length} cuts · imported{" "}
                        {fmtDate(imp.completedAt || imp.createdAt)}
                      </p>
                    </div>
                    <a
                      href={imp.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11.5px] text-[hsl(var(--primary))] hover:underline"
                    >
                      Source
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>

                  <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
                    {clips
                      .slice()
                      .sort((a, b) => b.score - a.score)
                      .map((clip) => {
                        const score = Math.round(clip.score * 100);
                        return (
                          <div key={clip.id} className="rounded-xl border border-border/80 bg-white/[0.015] p-3">
                            <div className="flex items-start justify-between gap-2">
                              <span className="num rounded-md border border-border bg-white/[0.03] px-1.5 py-0.5 text-[10.5px] text-muted-foreground">
                                {clock(clip.startSeconds)}–{clock(clip.endSeconds)}
                              </span>
                              <span
                                className={cn(
                                  "num text-[11px]",
                                  score >= 80
                                    ? "text-[hsl(var(--status-live))]"
                                    : score >= 70
                                      ? "text-[hsl(var(--status-review))]"
                                      : "text-muted-foreground",
                                )}
                              >
                                {score}
                              </span>
                            </div>
                            <p className="mt-2 line-clamp-3 text-[11.5px] leading-relaxed text-muted-foreground">
                              “{clip.transcript}”
                            </p>
                            <p className="mt-2 line-clamp-2 text-[10.5px] leading-relaxed text-muted-foreground/80">
                              {clip.hookReason}
                            </p>
                            <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                              <span className="text-[10.5px] text-muted-foreground num">
                                {fmtDuration(clip.durationSeconds)}
                              </span>
                              {clip.productionId ? (
                                <Link
                                  to="/review"
                                  search={{ production: clip.productionId }}
                                  className="inline-flex items-center gap-1 text-[10.5px] text-[hsl(var(--primary))] hover:underline"
                                >
                                  Open review
                                  <ArrowUpRight className="h-3 w-3" />
                                </Link>
                              ) : (
                                <span className="text-[10.5px] text-muted-foreground/70">Below promotion bar</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function clock(seconds) {
  const s = Math.round(Number(seconds) || 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
export default ClipStudioPage;
