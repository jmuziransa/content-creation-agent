"use client";

import { useEffect, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi, usePollSubscription, timeAgo } from "@/lib/api";

// Inspiration (user call): "copying channels but we're not copying them —
// we're getting ideas, reproducing everything they do but tuned to avoid
// copyright, for booming channels." Paste a successful channel → the formula
// is measured (cadence, durations, title patterns, topics) → briefs follow
// the SAME STRUCTURE with entirely new wording, re-targeted to your niche.

export default function InspirationPage() {
  return <AuthGate><Studio /></AuthGate>;
}

function Studio() {
  const { data: list, refresh } = useApi<any>("/api/inspiration");
  const targets: any[] = list?.targets || [];
  const [openId, setOpenId] = useState<string | null>(null);

  // poll while anything is still analyzing — shared timer, hidden-tab aware
  const analyzing = targets.some((t: any) => t.status === "analyzing");
  usePollSubscription("/api/inspiration", analyzing ? 3000 : 0, refresh);

  return (
    <main className="max-w-5xl mx-auto px-6 py-10">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <h1 className="t-heading-lg">Inspiration</h1>
          <p className="t-body-md text-ink-subdued mt-1">
            study booming channels · extract their formula · reproduce the structure in your own words
          </p>
        </div>
        <span className="chip">ideas, not copies</span>
      </div>

      <p className="t-caption text-ink-subdued mt-3 max-w-2xl">
        We measure the <span className="text-ok">formula</span> — upload cadence, video lengths,
        title patterns, topic clusters — from public metadata only. Briefs keep the structure and rhythm,
        never the titles or phrasing, so everything you produce is yours.
      </p>

      <AddTarget refresh={refresh} />

      {targets.length === 0 ? (
        <div className="card p-10 text-center mt-6">
          <p className="t-body-lg text-on-canvas-subdued">No channels studied yet.</p>
          <p className="t-caption mt-1">Paste a link like youtube.com/@someboomingchannel above.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4 mt-6">
          {targets.map((t: any) => (
            <TargetCard
              key={t.id}
              t={t}
              open={openId === t.id}
              onToggle={() => setOpenId(openId === t.id ? null : t.id)}
            />
          ))}
        </div>
      )}
    </main>
  );
}

function AddTarget({ refresh }: { refresh: () => void }) {
  const [url, setUrl] = useState("");
  const [niche, setNiche] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true); setError(null);
    try {
      await api("/api/inspiration", { method: "POST", body: JSON.stringify({ url, niche }) });
      setUrl("");
      refresh();
    } catch (e: any) {
      setError(e.message);
    } finally { setBusy(false); }
  }

  // QA round 2: one-click example channels — real, public, fast to analyze
  // (public metadata only). Clicking fills the form instead of submitting.
  const EXAMPLES = [
    { label: "MrBeast", url: "https://www.youtube.com/@MrBeast" },
    { label: "Veritasium", url: "https://www.youtube.com/@veritasium" },
    { label: "Ali Abdaal", url: "https://www.youtube.com/@aliabdaal" },
    { label: "The Plain Bagel (finance)", url: "https://www.youtube.com/@ThePlainBagel" }
  ];

  return (
    <div className="card p-5 mt-6">
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          className="field flex-1"
          placeholder="https://youtube.com/@boomingchannel"
          value={url}
          onChange={e => setUrl(e.target.value)}
          onKeyDown={e => e.key === "Enter" && url && submit()}
        />
        <input
          className="field sm:w-64"
          placeholder="your niche (for briefs)"
          value={niche}
          onChange={e => setNiche(e.target.value)}
          onKeyDown={e => e.key === "Enter" && url && submit()}
        />
        <button className="btn-primary whitespace-nowrap" disabled={!url || busy} onClick={submit}>
          {busy ? "queueing…" : "Analyze channel"}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <span className="t-caption text-ink-subdued">try one:</span>
        {EXAMPLES.map(x => (
          <button key={x.url} className="chip cursor-pointer" title={x.url}
            onClick={() => { setUrl(x.url); setError(null); }}>
            {x.label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="t-caption text-red-400 mt-2">{error}</p>}

      {/* QA round 2: a short preview of what the analysis returns, so the
          first run doesn't feel like a leap of faith */}
      <div className="mt-4 pt-4 border-t border-hairline flex flex-wrap gap-2">
        <span className="t-caption text-ink-subdued">you get:</span>
        {[
          "uploads / week", "median video length", "shorts share",
          "dominant title formula", "recurring topic clusters", "top performers", "tuned briefs for your niche"
        ].map(x => <span key={x} className="chip">{x}</span>)}
      </div>
    </div>
  );
}

function TargetCard({ t, open, onToggle }: { t: any; open: boolean; onToggle: () => void }) {
  const formula = t.formula ? (typeof t.formula === "string" ? JSON.parse(t.formula) : t.formula) : null;
  const label = t.channel_name || t.channel_ref || "channel";
  const statusChip =
    t.status === "ready" ? "chip chip-ok" :
    t.status === "analyzing" ? "chip chip-warn" :
    t.status === "failed" ? "chip chip-error" : "chip";

  return (
    <div className="card">
      <button onClick={onToggle} className="w-full text-left p-5 flex items-center gap-4 flex-wrap">
        <span className="t-body-lg text-white flex-1 min-w-0 truncate">{label}</span>
        {t.niche && <span className="chip">→ {t.niche}</span>}
        {t.video_count ? <span className="t-caption text-ink-subdued mono">{t.video_count} videos measured</span> : null}
        <span className={statusChip}>{t.status === "ready" ? "formula ready" : t.status}</span>
        <span className="t-caption text-ink-subdued">{timeAgo(t.created_at)}</span>
      </button>

      {t.status === "failed" && t.error && (
        <div className="px-5 pb-4"><p className="t-caption text-red-400">{t.error}</p></div>
      )}

      {open && (
        <div className="border-t border-hairline-deep p-5 flex flex-col gap-5">
          {t.status === "analyzing" && <p className="t-body-md text-ink-subdued">Measuring the channel… this reads public video metadata (titles, lengths, views, dates).</p>}
          {formula && <FormulaCard formula={formula} />}
          {t.status === "ready" && <Briefs target={t} />}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="tile p-3">
      <div className="t-caption text-ink-subdued">{label}</div>
      <div className="t-body-lg text-white mt-1">{value}</div>
      {sub && <div className="t-caption text-ink-subdued">{sub}</div>}
    </div>
  );
}

function FormulaCard({ formula }: { formula: any }) {
  const d = formula.durationProfile || {};
  const p = formula.titlePatterns || {};
  const mix = formula.formulaMix || {};
  return (
    <div className="flex flex-col gap-4">
      <h3 className="t-heading-md">Measured formula</h3>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="uploads / week" value={formula.cadencePerWeek != null ? String(formula.cadencePerWeek) : "?"} sub="the rhythm to match" />
        <Stat label="median length" value={d.medianSeconds ? `${Math.round(d.medianSeconds)}s` : "?"} sub={`p25 ${Math.round(d.p25Seconds || 0)}s · p75 ${Math.round(d.p75Seconds || 0)}s`} />
        <Stat label="shorts share" value={d.shortsSharePct != null ? `${d.shortsSharePct}%` : "?"} sub="≤ 65s videos" />
        <Stat label="dominant title formula" value={String(formula.dominantFormula || "?")} sub={mix[formula.dominantFormula] ? `${mix[formula.dominantFormula]}% of titles` : undefined} />
      </div>
      <div className="flex flex-wrap gap-2">
        <span className="chip">{p.withNumbersPct ?? "?"}% numbers</span>
        <span className="chip">{p.questionPct ?? "?"}% questions</span>
        <span className="chip">{p.howtoPct ?? "?"}% how-to</span>
        <span className="chip">{p.bracketsPct ?? "?"}% brackets</span>
        <span className="chip">avg {p.avgTitleWords ?? "?"} words/title</span>
      </div>
      {formula.recurringTopics?.length > 0 && (
        <div>
          <span className="t-caption block mb-2 text-ink-subdued">recurring topic clusters</span>
          <div className="flex flex-wrap gap-2">
            {formula.recurringTopics.map((topic: string) => <span key={topic} className="chip chip-lime">{topic}</span>)}
          </div>
        </div>
      )}
      {formula.topVideos?.length > 0 && (
        <div>
          <span className="t-caption block mb-2 text-ink-subdued">their best performers (your benchmarks)</span>
          <div className="tbl">
            {formula.topVideos.map((v: any, i: number) => (
              <div key={i} className="flex items-center gap-3 px-3 py-2">
                <span className="mono t-caption text-ink-subdued w-20 shrink-0">{v.views > 1_000_000 ? `${(v.views / 1_000_000).toFixed(1)}M` : v.views > 1000 ? `${Math.round(v.views / 1000)}K` : v.views} views</span>
                <span className="t-body-md text-on-canvas-subdued truncate flex-1">{v.title}</span>
                <span className="t-caption text-ink-subdued mono">{v.durationSeconds ? `${Math.round(v.durationSeconds)}s` : ""}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Briefs({ target }: { target: any }) {
  const { data: detail, refresh: refreshDetail } = useApi<any>(`/api/inspiration/${target.id}`);
  const { data: channelsData } = useApi<any>("/api/channels");
  const channels = (channelsData?.channels || []).filter((c: any) => c.status === "active");
  const briefs: any[] = detail?.target?.briefs || [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adopted, setAdopted] = useState<string | null>(null);

  async function generate() {
    setBusy(true); setError(null);
    try {
      await api(`/api/inspiration/${target.id}/briefs`, { method: "POST", body: JSON.stringify({ count: 5 }) });
      refreshDetail();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function adopt(briefId: string, channelId: string, format: string) {
    setError(null);
    try {
      await api(`/api/inspiration/briefs/${briefId}/adopt`, { method: "POST", body: JSON.stringify({ channelId, format }) });
      setAdopted(briefId);
      refreshDetail();
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h3 className="t-heading-md">Tuned briefs</h3>
        <button className="btn-primary" disabled={busy} onClick={generate}>
          {busy ? "generating…" : briefs.length ? "Generate 5 more" : "Generate briefs"}
        </button>
      </div>
      <p className="t-caption text-ink-subdued">
        Each brief keeps the measured structure (title formula, length, cadence) with original wording for your niche.
        {briefs[0]?.generator === "llm" ? " Written by your bound text provider." : " Heuristic templates — bind a text provider for richer briefs."}
      </p>
      {error && <p role="alert" className="t-caption text-red-400">{error}</p>}
      {briefs.length === 0 ? (
        <p className="t-body-md text-ink-subdued">No briefs yet — generate some.</p>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {briefs.map((b: any) => (
            <BriefCard key={b.id} b={b} channels={channels} adopted={adopted === b.id || b.status === "adopted"} onAdopt={adopt} />
          ))}
        </div>
      )}
    </div>
  );
}

function BriefCard({ b, channels, adopted, onAdopt }: { b: any; channels: any[]; adopted: boolean; onAdopt: (id: string, ch: string, fmt: string) => void }) {
  const structure: string[] = Array.isArray(b.structure) ? b.structure : [];
  const rec = b.format_recommendation || {};
  const [ch, setCh] = useState(channels[0]?.id || "");
  // channels arrive from a second fetch — a brief mounted before they land
  // kept its initial "" forever, the select matched no option, and Adopt
  // stayed permanently disabled even after the channels rendered
  useEffect(() => { setCh((c: string) => c || channels[0]?.id || ""); }, [channels]);
  return (
    <div className="tile p-4 flex flex-col gap-3">
      <div className="t-body-lg text-white">{b.title}</div>
      <p className="t-body-md text-on-canvas-subdued">{b.hook}</p>
      {structure.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {structure.map((s: string, i: number) => (
            <span key={i} className="chip">{i + 1}. {s}</span>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 flex-wrap">
        {rec.format && <span className="chip chip-lime">{rec.format}{rec.format === "short" ? " · ≤60s" : " · long"}</span>}
        <span className="t-caption text-ink-subdued">{b.rationale}</span>
      </div>
      {adopted ? (
        <span className="chip chip-ok w-fit">adopted → open the channel pipeline to generate</span>
      ) : channels.length > 0 ? (
        <div className="flex gap-2">
          <select className="field flex-1" value={ch} onChange={e => setCh(e.target.value)}>
            {channels.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="btn-ghost whitespace-nowrap" disabled={!ch} onClick={() => onAdopt(b.id, ch, rec.format || "short")}>Adopt</button>
        </div>
      ) : (
        <p className="t-caption text-ink-subdued">Create an active channel to adopt this brief.</p>
      )}
    </div>
  );
}
