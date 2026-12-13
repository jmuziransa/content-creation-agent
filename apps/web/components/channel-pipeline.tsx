"use client";

import { useEffect, useRef, useState } from "react";
import { api, useApi, usePollSubscription, fmtDuration } from "@/lib/api";
import { useFocusTrap } from "@/lib/focus";
import { Skeleton } from "@/components/states";

// Pipeline / Review console (plan §12.2 "Pipeline / Review"): give a title
// (the writer expands it) or a description (used as the brief), generate
// end-to-end, watch jobs in flight, then review with visibility + schedule
// before approval. Scheduled publishes land on the calendar.

export function PipelineBody({ channelId, channel, initialProduction }: { channelId: string; channel: any; initialProduction?: string }) {
  const jobsPath = `/api/channels/${channelId}/jobs`;
  const productionsPath = `/api/channels/${channelId}/productions`;
  const { data: ideasData } = useApi<any>(`/api/channels/${channelId}/ideas`);
  const { data: jobsData, refresh: refreshJobs } = useApi<any>(jobsPath);
  const { data: prodData, refresh: refreshProductions } = useApi<any>(productionsPath);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [format, setFormat] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState<string | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(initialProduction || null);

  const formats = (channel?.formats || []).map((f: any) => f.format);
  const activeFormat = format || formats[0] || "short";

  // live progress polling while a job is in flight, idle refresh otherwise —
  // both through the shared poller (audit WE-02): one timer per data key,
  // paused when the tab is hidden, no requests at all once the component
  // unmounts because the last subscriber tears the timer down.
  const running = (jobsData?.jobs || []).some((j: any) => ["queued", "running"].includes(j.status));
  const idleMs = running || busy ? 0 : 15_000;
  usePollSubscription(jobsPath, running ? 4000 : idleMs, refreshJobs);
  usePollSubscription(productionsPath, running ? 0 : idleMs, refreshProductions);

  async function generate(payload: any, onQueued?: () => void) {
    setBusy(true);
    setError(null);
    try {
      const res = await api(`/api/channels/${channelId}/generate`, { method: "POST", body: JSON.stringify(payload) });
      setQueued(res.generationJobId);
      refreshJobs();
      onQueued?.();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    // title only → the writer creates the description; both → used as the
    // brief to respect and improve. Generate does everything after this.
    // The fields clear only after queueing actually succeeds: generate()
    // handles its own errors, and clearing here used to wipe the typed
    // brief while the failure rendered under an empty form.
    generate(
      { topic: title.trim(), description: description.trim() || undefined, format: activeFormat },
      () => { setTitle(""); setDescription(""); }
    );
  }

  const jobs = jobsData?.jobs || [];
  const productions = prodData?.productions || [];
  const ideas = ideasData?.ideas || [];
  const inReview = productions.filter((p: any) => ["needs_review", "needs_attention"].includes(p.status));
  const done = productions.filter((p: any) => !["needs_review", "needs_attention"].includes(p.status));
  const runningJobs = jobs.filter((j: any) => ["queued", "running"].includes(j.status));

  return (
    <div className="flex flex-col gap-8">
      {/* generate card */}
      <div className="card p-6">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h2 className="t-body-lg">Generate in {String(channel.mode_id || "").replace(/_/g, " ")} mode</h2>
            <p className="t-caption mt-1">
              Give a title — the writer expands it into a script. Add a description to steer it; both are used as the brief.
            </p>
          </div>
          <span className="chip">one click does everything: script → voice → render → QA</span>
        </div>
        <form className="mt-4 flex flex-col gap-3" onSubmit={submit}>
          <div className="flex gap-3 flex-wrap">
            <input className="field flex-1 min-w-64" placeholder="Title — e.g. What if Rome never fell" value={title} onChange={e => setTitle(e.target.value)} />
            <select className="field w-32" value={activeFormat} onChange={e => setFormat(e.target.value)}>
              {formats.map((f: string) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
          <textarea className="field" rows={2} placeholder="Description / brief (optional) — what the video should cover; the writer improves on it" value={description} onChange={e => setDescription(e.target.value)} />
          <div className="flex items-center gap-4">
            <button className="btn-primary" disabled={busy || !title.trim() || channel.status !== "active"}>
              {busy ? "Queueing…" : "Generate"}
            </button>
            {queued && !running && <span className="t-caption text-ok">queued ✓ — it will appear under jobs in flight</span>}
          </div>
        </form>
        {channel.status !== "active" && <p className="t-caption text-warn mt-2">Channel is {channel.status} — activate it in Settings to generate.</p>}
        {error && <p role="alert" className="text-[13px] text-error mt-3">{error}</p>}
      </div>

      {/* ideas backlog */}
      {ideas.length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">Idea backlog</h2>
          <div className="overflow-x-auto mt-4">
            <table className="tbl">
              <thead>
                <tr><th>Idea</th><th>Angle</th><th>Format</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {ideas.slice(0, 10).map((i: any) => (
                  <tr key={i.id}>
                    <td className="text-white">{i.title}</td>
                    <td className="text-ink-subdued">{i.angle}</td>
                    <td><span className="chip">{i.format}</span></td>
                    <td><span className={`chip ${i.status === "new" ? "chip-ok" : ""}`}>{i.status}</span></td>
                    <td>
                      <button className="btn-ghost" disabled={busy} onClick={() => generate({ ideaId: i.id, format: i.format })}>
                        Generate
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* jobs in flight — audit WE-06: the panel refreshes every 4 s while a
          job runs, so the count is announced through a live region. */}
      <p role="status" aria-live="polite" className="sr-only">
        {runningJobs.length > 0
          ? `${runningJobs.length} job${runningJobs.length === 1 ? "" : "s"} in flight`
          : "No jobs in flight"}
      </p>
      {runningJobs.length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">Jobs in flight</h2>
          <div className="mt-4 flex flex-col gap-4">
            {runningJobs.map((j: any) => (
              <div key={j.id}>
                <div className="flex justify-between t-body-md">
                  <span className="text-on-canvas-subdued truncate">{j.topic}</span>
                  <span className="mono text-primary">{j.stage} · {j.progress}%</span>
                </div>
                <div className="h-1.5 mt-1.5 rounded bg-hairline overflow-hidden">
                  <div className="h-full bg-primary transition-all" style={{ width: `${j.progress}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* awaiting review */}
      <section>
        <h2 className="t-heading-md">Awaiting your review</h2>
        {inReview.length === 0 ? (
          <p className="t-caption mt-3">Nothing waiting. Approvals land here with facts, rights and disclosure checks.</p>
        ) : (
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5 mt-4">
            {inReview.map((p: any) => (
              <ProductionCard key={p.id} p={p} onReview={() => setReviewId(p.id)} />
            ))}
          </div>
        )}
      </section>

      {/* produced */}
      {done.length > 0 && (
        <section>
          <h2 className="t-heading-md">Produced</h2>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5 mt-4">
            {done.slice(0, 9).map((p: any) => <ProductionCard key={p.id} p={p} onReview={() => setReviewId(p.id)} />)}
          </div>
        </section>
      )}

      {reviewId && (
        <ReviewDialog channelId={channelId} productionId={reviewId}
          onClose={() => { setReviewId(null); refreshProductions(); }} />
      )}
    </div>
  );
}

function ProductionCard({ p, onReview }: { p: any; onReview: () => void }) {
  // dry_run = "rehearsed", never "published" (audit IN-01): a rehearsal is
  // not a publication and the record must not read like one
  const statusChip = p.status === "needs_review" ? "chip-warn"
    : p.status === "needs_attention" ? "chip-error"
    : p.status === "published" ? "chip-ok"
    : p.status === "dry_run" ? "chip-warn"
    : "";
  const vertical = p.format === "short" || p.aspect_ratio === "9:16";
  return (
    <div className="card overflow-hidden">
      <button onClick={onReview} className="block w-full text-left">
        <div className={`${vertical ? "aspect-[9/16]" : "aspect-video"} bg-canvas-deep relative`}>
          {p.thumbnail_url ? (
            <img src={p.thumbnail_url} alt={p.title} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full grid place-items-center t-caption">no thumbnail</div>
          )}
          <span className={`chip absolute top-3 left-3 ${statusChip}`}>{p.status.replace(/_/g, " ")}</span>
        </div>
        <div className="p-4">
          <div className="t-body-md text-white truncate">{p.title || "untitled"}</div>
          <div className="t-caption mt-1">
            {p.format} · {fmtDuration(Number(p.duration_seconds) || 0)} · quality {p.quality_score ?? "—"}
            {p.simulated ? " · simulated (blocked)" : ""}
          </div>
        </div>
      </button>
    </div>
  );
}

// Also reused by the channel Content tab (QA v4) as the "View" dialog.
export function ReviewDialog({ channelId, productionId, onClose }: { channelId: string; productionId: string; onClose: () => void }) {
  const { data, error, loading } = useApi<any>(`/api/channels/${channelId}/productions/${productionId}`);
  const [notes, setNotes] = useState("");
  const [visibility, setVisibility] = useState("public");
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState<string | null>(null);
  const [played, setPlayed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  // keyboard access (audit WE-06): Escape closes, and the shared focus trap
  // moves focus in, wraps Tab at both ends, and restores it to the row that
  // opened the dialog on close. Before this, Tab walked out of an
  // `aria-modal` dialog into the page behind it.
  useFocusTrap(dialogRef, true);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // track a studio play once per open (real engagement signal)
  function onPlay() {
    if (played) return;
    setPlayed(true);
    api(`/api/channels/${channelId}/productions/${productionId}/play`, { method: "POST" }).catch(() => {});
  }

  async function act(kind: "approve" | "reject") {
    setBusy(true);
    setDecision(null);
    try {
      if (kind === "approve") {
        const res = await api(`/api/channels/${channelId}/productions/${productionId}/approve`, {
          method: "POST",
          body: JSON.stringify({
            notes,
            visibility,
            scheduledFor: when ? new Date(when).toISOString() : undefined
          })
        });
        setDecision(`Approved — ${res.targets?.length || 0} publish target(s) ${when ? "scheduled" : "created"}. They appear on the calendar.`);
      } else {
        await api(`/api/channels/${channelId}/productions/${productionId}/reject`, {
          method: "POST",
          body: JSON.stringify({ notes })
        });
        setDecision("Rejected.");
      }
    } catch (e: any) {
      setDecision(`Error: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="fixed inset-0 bg-black/70 grid place-items-center z-50"><div className="card p-8"><Skeleton rows={3} /></div></div>;
  if (error || !data?.production) return null;
  const p = data.production;
  const q = p.quality || {};
  const isVertical = p.format === "short" || String(p.aspect_ratio || "") === "9:16" || String(p.aspect_ratio || "") === "1:1";

  return (
    <div className="fixed inset-0 bg-black/70 grid place-items-center z-50 p-4 overflow-y-auto" onKeyDown={e => { if (e.key === "Escape") onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={p.title || "production review"} tabIndex={-1} className="card p-7 max-w-3xl w-full my-8 max-h-[92vh] overflow-y-auto focus:outline-none">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="t-heading-md">{p.title || "untitled"}</h2>
            <p className="t-caption mt-1">
              {p.format} · {fmtDuration(Number(p.duration_seconds) || 0)} · {p.mode_id}
            </p>
          </div>
          <button onClick={onClose} className="btn-ghost">Close ✕</button>
        </div>

        <div className="grid md:grid-cols-2 gap-5 mt-6">
          <div className={`rounded-xl overflow-hidden border border-hairline bg-black grid place-items-center ${isVertical ? "p-3" : ""}`}>
            {p.video_url ? (
              isVertical ? (
                <video controls src={p.video_url} poster={p.thumbnail_url} className="h-[360px] w-auto max-w-full" onPlay={onPlay} />
              ) : (
                <video controls src={p.video_url} poster={p.thumbnail_url} className="w-full" onPlay={onPlay} />
              )
            ) : (
              <div className="aspect-video grid place-items-center t-caption w-full">no video file</div>
            )}
          </div>
          <div className="flex flex-col gap-4">
            <QualityChecks q={q} />
            <ProvenanceBox prov={p.provenance} />
            <DisclosureBox disc={p.disclosure} />
          </div>
        </div>

        {/* scenes */}
        {data.scenes?.length > 0 && (
          <details className="mt-5">
            <summary className="t-body-md text-on-canvas-subdued cursor-pointer">Scene script ({data.scenes.length} scenes)</summary>
            <div className="mt-3 flex flex-col gap-2 max-h-64 overflow-y-auto">
              {data.scenes.map((s: any) => (
                <div key={s.id} className="tile p-3">
                  <span className="mono text-[10px] text-primary">{String(s.idx).padStart(2, "0")} · {s.kind} · {Number(s.duration_seconds).toFixed(1)}s</span>
                  <p className="t-body-md text-on-canvas-subdued mt-1">{s.narration}</p>
                  {s.on_screen && <span className="chip mt-1">{s.on_screen}</span>}
                </div>
              ))}
            </div>
          </details>
        )}

        {/* publish plan: visibility + schedule */}
        {data.targets?.length > 0 && (
          <div className="tile p-4 mt-5">
            <div className="t-body-md text-white">Publish targets</div>
            <div className="flex flex-wrap gap-2 mt-2">
              {data.targets.map((t: any) => (
                <span key={t.id} className={`chip ${t.status === "published" ? "chip-ok" : t.status === "dead" || t.status === "failed" ? "chip-error" : "chip-warn"}`}>
                  {t.platform} · {t.status}{t.scheduled_for ? ` · ${new Date(t.scheduled_for).toLocaleString()}` : ""}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* decision */}
        {["needs_review", "needs_attention"].includes(p.status) && !decision && (
          <div className="mt-6 border-t border-hairline pt-6">
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="t-caption">Upload visibility</span>
                <select className="field" value={visibility} onChange={e => setVisibility(e.target.value)}>
                  <option value="public">Public</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="t-caption">Schedule (optional — blank = next format window)</span>
                <input className="field" type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} />
              </label>
            </div>
            <textarea className="field mt-4" rows={2} placeholder="Review notes (optional)" value={notes} onChange={e => setNotes(e.target.value)} />
            <div className="flex gap-3 mt-4 justify-end">
              <button className="btn-ghost" disabled={busy} onClick={() => act("reject")}>Reject</button>
              <button className="btn-primary" disabled={busy || p.simulated} onClick={() => act("approve")}>
                {p.simulated ? "Blocked (simulated)" : "Approve & schedule"}
              </button>
            </div>
            {p.simulated && <p className="t-caption mt-2 text-error">Simulated production — it can never be approved or published.</p>}
          </div>
        )}
        {decision && <p className="t-body-md text-primary mt-6">{decision}</p>}
      </div>
    </div>
  );
}

function QualityChecks({ q }: { q: any }) {
  const checks = q?.checks || [];
  return (
    <div className="tile p-4">
      <div className="t-body-md text-white">Quality checks {q?.score !== undefined && <span className="mono text-primary">{q.score}</span>}</div>
      <div className="mt-2 flex flex-col gap-1.5">
        {checks.map((c: any) => (
          <div key={c.name} className="flex items-center justify-between t-caption">
            <span>{c.name.replace(/_/g, " ")}</span>
            <span className={c.ok ? "text-ok" : "text-error"}>{c.ok ? "pass" : c.detail?.slice(0, 30) || "fail"}</span>
          </div>
        ))}
        {!checks.length && <span className="t-caption">no checks recorded</span>}
      </div>
    </div>
  );
}

function ProvenanceBox({ prov }: { prov: any }) {
  const claims = prov?.claims || [];
  return (
    <div className="tile p-4">
      <div className="t-body-md text-white">Evidence desk</div>
      {claims.length ? claims.map((c: any, i: number) => (
        <div key={i} className="t-caption mt-1.5">
          {c.verified ? <span className="text-ok">✓</span> : <span className="text-warn">○</span>} {c.claim?.slice(0, 80)}
        </div>
      )) : <p className="t-caption mt-1">{prov?.note || "no claims recorded"}</p>}
    </div>
  );
}

function DisclosureBox({ disc }: { disc: any }) {
  return (
    <div className="tile p-4">
      <div className="t-body-md text-white">AI disclosure</div>
      <p className="t-caption mt-1">
        synthetic media: {disc?.syntheticMedia ? "yes — labeled on publish" : "no"} · reasoning: {disc?.reasoning || "—"}
      </p>
    </div>
  );
}
