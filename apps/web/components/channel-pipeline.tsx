"use client";

import { useEffect, useState } from "react";
import { api, useApi, fmtDuration, timeAgo } from "@/lib/api";

// Pipeline / Review console (plan §12.2 "Pipeline / Review"): ideas →
// generate → jobs in flight → productions with the review gate
// (facts / rights / disclosure / mode QA) → approve or reject.

export function PipelineBody({ channelId, channel, initialProduction }: { channelId: string; channel: any; initialProduction?: string }) {
  const { data: ideasData, refresh: refreshIdeas } = useApi<any>(`/api/channels/${channelId}/ideas`);
  const { data: jobsData, refresh: refreshJobs } = useApi<any>(`/api/channels/${channelId}/jobs`);
  const { data: prodData, refresh: refreshProductions } = useApi<any>(`/api/channels/${channelId}/productions`);
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(initialProduction || null);

  // live progress polling while a job is in flight
  const running = (jobsData?.jobs || []).some((j: any) => ["queued", "running"].includes(j.status));
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => refreshJobs(), 4000);
    return () => clearInterval(t);
  }, [running, refreshJobs]);

  useEffect(() => {
    if (running || busy) return;
    const t = setInterval(() => { refreshJobs(); refreshProductions(); }, 15_000);
    return () => clearInterval(t);
  }, [running, busy, refreshJobs, refreshProductions]);

  async function generate(payload: any) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/channels/${channelId}/generate`, { method: "POST", body: JSON.stringify(payload) });
      refreshJobs();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const jobs = jobsData?.jobs || [];
  const productions = prodData?.productions || [];
  const ideas = ideasData?.ideas || [];
  const inReview = productions.filter((p: any) => ["needs_review", "needs_attention"].includes(p.status));
  const done = productions.filter((p: any) => !["needs_review", "needs_attention"].includes(p.status));

  return (
    <div className="flex flex-col gap-8">
      {/* generate row */}
      <div className="card p-6">
        <h2 className="t-body-lg">Generate in {channel.mode_id.replace(/_/g, " ")} mode</h2>
        <p className="t-caption mt-1">
          The mode lock applies: only its stages run. Free defaults render a real MP4.
        </p>
        <form
          className="flex gap-3 mt-4 flex-wrap"
          onSubmit={e => { e.preventDefault(); if (topic.trim()) generate({ topic, format: "short" }); setTopic(""); }}
        >
          <input className="field flex-1 min-w-64" placeholder="Topic — e.g. What if Rome never fell" value={topic} onChange={e => setTopic(e.target.value)} />
          <button className="btn-primary" disabled={busy || !topic.trim() || channel.status !== "active"}>
            {busy ? "Queueing…" : "Generate"}
          </button>
        </form>
        {channel.status !== "active" && <p className="t-caption text-[#e8b35a] mt-2">Channel is {channel.status} — activate it in Settings to generate.</p>}
        {error && <p className="text-[13px] text-[#ff6b5e] mt-3">{error}</p>}
      </div>

      {/* ideas backlog */}
      {ideas.length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">Idea backlog</h2>
          <div className="tbl-wrap mt-4 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th>Idea</th><th>Angle</th><th>Format</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {ideas.slice(0, 10).map((i: any) => (
                  <tr key={i.id}>
                    <td className="text-white">{i.title}</td>
                    <td className="text-[#8a8781]">{i.angle}</td>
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

      {/* jobs in flight */}
      {jobs.filter((j: any) => ["queued", "running"].includes(j.status)).length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">Jobs in flight</h2>
          <div className="mt-4 flex flex-col gap-4">
            {jobs.filter((j: any) => ["queued", "running"].includes(j.status)).map((j: any) => (
              <div key={j.id}>
                <div className="flex justify-between t-body-md">
                  <span className="text-[#d9d9d9]">{j.topic}</span>
                  <span className="mono text-[#ccff00]">{j.stage} · {j.progress}%</span>
                </div>
                <div className="h-1.5 mt-1.5 rounded bg-[#35322d] overflow-hidden">
                  <div className="h-full bg-[#ccff00] transition-all" style={{ width: `${j.progress}%` }} />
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
  const statusChip = p.status === "needs_review" ? "chip-warn" : p.status === "needs_attention" ? "chip-error" : p.status === "published" ? "chip-ok" : "";
  return (
    <div className="card overflow-hidden">
      <button onClick={onReview} className="block w-full text-left">
        <div className="aspect-video bg-[#1c180d] relative">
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

function ReviewDialog({ channelId, productionId, onClose }: { channelId: string; productionId: string; onClose: () => void }) {
  const { data, error, loading } = useApi<any>(`/api/channels/${channelId}/productions/${productionId}`);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState<string | null>(null);

  async function act(kind: "approve" | "reject") {
    setBusy(true);
    setDecision(null);
    try {
      const res = await api(`/api/channels/${channelId}/productions/${productionId}/${kind}`, {
        method: "POST",
        body: JSON.stringify({ notes })
      });
      setDecision(kind === "approve"
        ? `Approved — ${res.targets?.length || 0} publish target(s) created.`
        : "Rejected.");
    } catch (e: any) {
      setDecision(`Error: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="fixed inset-0 bg-black/70 grid place-items-center z-50"><div className="card p-8 t-body-md">Loading production…</div></div>;
  if (error || !data?.production) return null;
  const p = data.production;
  const q = p.quality || {};

  return (
    <div className="fixed inset-0 bg-black/70 grid place-items-center z-50 p-4 overflow-y-auto">
      <div className="card p-7 max-w-3xl w-full my-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="t-heading-md">{p.title || "untitled"}</h2>
            <p className="t-caption mt-1">
              {p.format} · {fmtDuration(Number(p.duration_seconds) || 0)} · {p.mode_id}/{p.harness_id}
            </p>
          </div>
          <button onClick={onClose} className="btn-ghost">Close ✕</button>
        </div>

        <div className="grid md:grid-cols-2 gap-5 mt-6">
          <div className="rounded-xl overflow-hidden border border-[#35322d] bg-black">
            {p.video_url ? (
              <video controls src={p.video_url} poster={p.thumbnail_url} className="w-full" />
            ) : (
              <div className="aspect-video grid place-items-center t-caption">no video file</div>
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
            <summary className="t-body-md text-[#d9d9d9] cursor-pointer">Scene script ({data.scenes.length} scenes)</summary>
            <div className="mt-3 flex flex-col gap-2 max-h-64 overflow-y-auto">
              {data.scenes.map((s: any) => (
                <div key={s.id} className="tile p-3">
                  <span className="mono text-[10px] text-[#ccff00]">{String(s.idx).padStart(2, "0")} · {s.kind} · {Number(s.duration_seconds).toFixed(1)}s</span>
                  <p className="t-body-md text-[#d9d9d9] mt-1">{s.narration}</p>
                  {s.on_screen && <span className="chip mt-1">{s.on_screen}</span>}
                </div>
              ))}
            </div>
          </details>
        )}

        {/* decision */}
        {["needs_review", "needs_attention"].includes(p.status) && !decision && (
          <div className="mt-6 border-t border-[#35322d] pt-6">
            <textarea className="field" rows={2} placeholder="Review notes (optional)" value={notes} onChange={e => setNotes(e.target.value)} />
            <div className="flex gap-3 mt-4 justify-end">
              <button className="btn-ghost" disabled={busy} onClick={() => act("reject")}>Reject</button>
              <button className="btn-primary" disabled={busy || p.simulated} onClick={() => act("approve")}>
                {p.simulated ? "Blocked (simulated)" : "Approve & schedule"}
              </button>
            </div>
            {p.simulated && <p className="t-caption mt-2 text-[#ff6b5e]">Simulated production — it can never be approved or published.</p>}
          </div>
        )}
        {decision && <p className="t-body-md text-[#ccff00] mt-6">{decision}</p>}
      </div>
    </div>
  );
}

function QualityChecks({ q }: { q: any }) {
  const checks = q?.checks || [];
  return (
    <div className="tile p-4">
      <div className="t-body-md text-white">Quality checks {q?.score !== undefined && <span className="mono text-[#ccff00]">{q.score}</span>}</div>
      <div className="mt-2 flex flex-col gap-1.5">
        {checks.map((c: any) => (
          <div key={c.name} className="flex items-center justify-between t-caption">
            <span>{c.name.replace(/_/g, " ")}</span>
            <span className={c.ok ? "text-[#9bd94e]" : "text-[#ff6b5e]"}>{c.ok ? "pass" : c.detail?.slice(0, 30) || "fail"}</span>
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
          {c.verified ? <span className="text-[#9bd94e]">✓</span> : <span className="text-[#e8b35a]">○</span>} {c.claim?.slice(0, 80)}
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
