"use client";

import { useEffect, useMemo, useState } from "react";
import { api, useApi, fmtDateTime } from "@/lib/api";

// Prompt registry (plan §20.6): versioned prompts per mode + stage.
// QA round 2 additions:
//   • "used by" — which channels run this mode (they all resolve the active
//     version per stage)
//   • Compare — pick any two versions of a stage and see a side-by-side
//     line diff before activating a new one
//   • Test — render a template against a sample topic through the same
//     renderer the pipeline uses; instant, deterministic, no model calls.

export default function PromptsPage() {
  return <Prompts />;
}

function Prompts() {
  const [modeId, setModeId] = useState("kinetic");
  const { data, refresh } = useApi<any>(`/api/prompts?modeId=${modeId}`);
  const { data: golden } = useApi<any>(`/api/prompts/golden?modeId=${modeId}`);
  const { data: channelsData } = useApi<any>("/api/channels");
  const stages: string[] = data?.stages || [];
  const modes: string[] = data?.modes || [];
  const prompts = data?.prompts || [];
  const [edit, setEdit] = useState<{ stage: string; template: string } | null>(null);
  const [runResult, setRunResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [compare, setCompare] = useState<string | null>(null); // stage being compared
  const [testTarget, setTestTarget] = useState<{ stage: string; template: string } | null>(null);

  // channels bound to this mode — the active version of every stage in it
  // is what their pipeline resolves (QA round 2: show it where it matters)
  const usedBy = useMemo(
    () => (channelsData?.channels || []).filter((c: any) => c.mode_id === modeId),
    [channelsData, modeId]
  );

  async function save() {
    if (!edit) return;
    setError(null); setSaved(null);
    try {
      const res = await api("/api/prompts", {
        method: "POST",
        body: JSON.stringify({ modeId, stage: edit.stage, template: edit.template, name: `${modeId} ${edit.stage} custom`, activate: true })
      });
      setSaved(`Saved as v${res.version}${res.active ? " and activated" : ""}.`);
      setEdit(null);
      refresh();
    } catch (e: any) { setError(e.message); }
  }

  async function activate(id: string) {
    // a failed activation (network, role revoked) used to reject with no
    // handler while the row kept looking inactive-but-clicked
    setError(null);
    try {
      await api(`/api/prompts/${id}/activate`, { method: "POST" });
      refresh();
    } catch (e: any) { setError(e.message); }
  }

  async function runGolden() {
    setError(null);
    try {
      setRunResult(await api("/api/prompts/golden/run", { method: "POST", body: JSON.stringify({ modeId }) }));
    } catch (e: any) { setError(e.message); }
  }

  const grouped: Record<string, any[]> = {};
  for (const p of prompts) (grouped[p.stage] ||= []).push(p);

  return (
    <div>
      <p className="t-body-md text-[#8a8781]">
        Versioned prompts per mode and stage — reproducibility when models change. The active version drives script generation;
        golden samples regression-check a template before you trust it.
      </p>

      <div className="flex flex-wrap items-center gap-2 mt-6">
        {modes.map(m => (
          <button key={m} className={`chip cursor-pointer ${m === modeId ? "chip-ok" : ""}`} onClick={() => { setModeId(m); setEdit(null); setRunResult(null); setCompare(null); setTestTarget(null); }}>
            {m}
          </button>
        ))}
      </div>

      {usedBy.length > 0 && (
        <p className="t-caption mt-3">
          this mode's prompts are used by:{" "}
          {usedBy.map((c: any, i: number) => (
            <span key={c.id}>
              {i > 0 && ", "}
              <span className="text-[#ccff00]">{c.name}</span>
            </span>
          ))}
        </p>
      )}

      {stages.map(stage => (
        <div key={stage} className="card p-5 mt-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <h2 className="t-heading-md">{stage}</h2>
            <div className="flex items-center gap-3">
              {!(grouped[stage] || []).some(p => p.is_active) && (
                <span className="chip chip-warn">no active version — pipeline uses the bundled default</span>
              )}
              {(grouped[stage] || []).length > 1 && (
                <button className="btn-ghost !py-1.5" onClick={() => setCompare(compare === stage ? null : stage)}>
                  {compare === stage ? "Close compare" : "Compare versions"}
                </button>
              )}
            </div>
          </div>
          {(grouped[stage] || []).length === 0 ? (
            <p className="t-caption mt-2">No versions yet.</p>
          ) : compare === stage ? (
            <CompareView versions={grouped[stage] || []} />
          ) : (
            <table className="tbl mt-3">
              <thead><tr><th>Version</th><th>Name</th><th>Template</th><th>State</th><th>Updated</th><th></th></tr></thead>
              <tbody>
                {(grouped[stage] || []).map(p => (
                  <tr key={p.id}>
                    <td className="mono t-caption">v{p.version}</td>
                    <td>{p.name}</td>
                    <td className="t-caption max-w-72 truncate" title={p.template.slice(0, 200)}>{p.template.slice(0, 80)}…</td>
                    <td>{p.is_active ? <span className="chip chip-ok">active</span> : <button className="chip cursor-pointer" onClick={() => activate(p.id)}>activate</button>}</td>
                    <td className="t-caption">{fmtDateTime(p.updated_at)}</td>
                    <td className="whitespace-nowrap">
                      <button className="chip cursor-pointer" onClick={() => setTestTarget({ stage, template: p.template })}>test</button>
                      <button className="chip cursor-pointer ml-2" onClick={() => setEdit({ stage, template: p.template })}>edit as new</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}

      {testTarget && (
        /* key: clicking "test" on a different version used to update the
           props of the still-mounted TestPrompt whose useState(template)
           initializer had already run — the panel kept rendering and could
           "Use as edit draft" the PREVIOUS version's text in a version
           comparison tool */
        <TestPrompt key={`${modeId}:${testTarget.stage}:${testTarget.template.slice(0, 48)}`}
          modeId={modeId} stage={testTarget.stage} template={testTarget.template}
          onClose={() => setTestTarget(null)}
          onUseDraft={t => { setEdit({ stage: testTarget.stage, template: t }); setTestTarget(null); }} />
      )}

      {edit && (
        <div className="card p-6 mt-4">
          <h2 className="t-heading-md">New {modeId}/{edit.stage} version</h2>
          <p className="t-caption mt-1">Saving creates a new version and activates it. Variables: <span className="mono">{"{{topic}}"}</span> <span className="mono">{"{{format}}"}</span> <span className="mono">{"{{durationSeconds}}"}</span> <span className="mono">{"{{channelName}}"}</span> <span className="mono">{"{{niche}}"}</span> <span className="mono">{"{{mode}}"}</span></p>
          <textarea className="field mt-3 font-mono text-[12px]" rows={10} value={edit.template} onChange={e => setEdit({ ...edit, template: e.target.value })} />
          <div className="flex items-center gap-4 mt-3 flex-wrap">
            <button className="btn-primary" onClick={save}>Save + activate</button>
            <button className="btn-secondary" onClick={() => setTestTarget({ stage: edit.stage, template: edit.template })}>Test render</button>
            <button className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button>
            {saved && <span className="t-caption text-[#9bd94e]">{saved}</span>}
            {error && <span className="t-caption text-[#ff6b5e]">{error}</span>}
          </div>
        </div>
      )}

      <div className="card p-6 mt-6">
        <div className="flex items-center justify-between gap-4">
          <h2 className="t-heading-md">Golden samples</h2>
          <button className="btn-secondary" onClick={runGolden}>Run golden samples</button>
        </div>
        <p className="t-caption mt-1">Deterministic rendering check of the active template against recorded expectations — no model calls, no cost.</p>
        {(golden?.samples || []).length === 0 ? (
          <p className="t-caption mt-3">No golden samples for this mode yet.</p>
        ) : (
          <table className="tbl mt-3">
            <thead><tr><th>Name</th><th>Stage</th><th>Input</th><th>Expected</th></tr></thead>
            <tbody>
              {(golden?.samples || []).map((s: any) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td><span className="chip">{s.stage}</span></td>
                  <td className="t-caption max-w-56 truncate">{JSON.stringify(s.input)}</td>
                  <td className="t-caption max-w-72 truncate">{s.expected.slice(0, 90)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {runResult && (
          <div className="mt-4">
            <p className="t-body-md">
              <span className={runResult.failed > 0 ? "text-[#ff6b5e]" : "text-[#9bd94e]"}>
                {runResult.passed}/{runResult.total} passed
              </span>
              <span className="t-caption"> · active template: {runResult.prompt.source} v{runResult.prompt.version}</span>
            </p>
            {runResult.results?.filter((r: any) => !r.pass).map((r: any) => (
              <div key={r.id} className="tile p-3 mt-2">
                <p className="t-caption text-[#ff6b5e]">✕ {r.name}</p>
                <p className="t-caption mono mt-1 whitespace-pre-wrap break-all">{r.rendered.slice(0, 300)}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Compare: any two versions of a stage, side-by-side with a line diff ── */

function CompareView({ versions }: { versions: any[] }) {
  const sorted = [...versions].sort((a, b) => b.version - a.version);
  const [aId, setAId] = useState((sorted.find(v => v.is_active) || sorted[0]).id);
  const [bId, setBId] = useState((sorted.find(v => !v.is_active) || sorted[1] || sorted[0]).id);
  const a = sorted.find(v => v.id === aId) || sorted[0];
  const b = sorted.find(v => v.id === bId) || sorted[1] || sorted[0];

  // simple LCS line diff: identical lines, removed (in a, not b) and added
  // (in b, not a) — good enough to see what a new version actually changes
  const diff = useMemo(() => lineDiff(String(a?.template || "").split("\n"), String(b?.template || "").split("\n")), [a?.template, b?.template]);

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-3">
        <select className="field max-w-56" value={aId} onChange={e => setAId(e.target.value)} aria-label="Version A">
          {sorted.map(v => <option key={v.id} value={v.id}>v{v.version}{v.is_active ? " (active)" : ""}</option>)}
        </select>
        <span className="t-caption text-[#8a8781]">↔</span>
        <select className="field max-w-56" value={bId} onChange={e => setBId(e.target.value)} aria-label="Version B">
          {sorted.map(v => <option key={v.id} value={v.id}>v{v.version}{v.is_active ? " (active)" : ""}</option>)}
        </select>
        <span className="t-caption text-[#8a8781]">
          left {diff.removed} removed · right {diff.added} added
        </span>
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-4">
        {[
          { v: a, lines: diff.a, tone: "" },
          { v: b, lines: diff.b, tone: "" }
        ].map(({ v, lines }) => (
          <div key={v.id} className="tile p-0 overflow-hidden">
            <div className="px-4 py-2 border-b border-[#35322d] t-caption">
              v{v.version}{v.is_active ? " · active" : ""} — {v.name}
            </div>
            <pre className="mono text-[11px] leading-5 p-4 overflow-x-auto">
              {lines.map((l: any, i: number) => (
                <div key={i} className={l.t === "-" ? "text-[#ff6b6b] bg-[#ff6b5e]/10" : l.t === "+" ? "text-[#9bd94e] bg-[#9bd94e]/10" : "text-[#d9d9d9]"}>
                  {l.t === " " ? "  " : l.t + " "}{l.s}
                </div>
              ))}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}

function lineDiff(aLines: string[], bLines: string[]) {
  const n = aLines.length, m = bLines.length;
  // dp[i][j] = LCS length of aLines[i:], bLines[j:]
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = aLines[i] === bLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const a: any[] = [], b: any[] = [];
  let i = 0, j = 0, added = 0, removed = 0;
  while (i < n && j < m) {
    if (aLines[i] === bLines[j]) { a.push({ t: " ", s: aLines[i] }); b.push({ t: " ", s: bLines[j] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { a.push({ t: "-", s: aLines[i] }); b.push({ t: " ", s: "" }); i++; removed++; }
    else { a.push({ t: " ", s: "" }); b.push({ t: "+", s: bLines[j] }); j++; added++; }
  }
  while (i < n) { a.push({ t: "-", s: aLines[i++] }); removed++; }
  while (j < m) { b.push({ t: "+", s: bLines[j++] }); added++; }
  return { a, b, added, removed };
}

/* ── Test: render a template against a sample topic (no model calls) ──── */

function TestPrompt({ modeId, stage, template, onClose, onUseDraft }: {
  modeId: string; stage: string; template: string;
  onClose: () => void; onUseDraft: (t: string) => void;
}) {
  const [draft, setDraft] = useState(template);
  const [topic, setTopic] = useState("why the sky is blue");
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // belt-and-braces with the key above: if the mounted panel ever receives
  // a new template, the draft follows it instead of silently keeping the
  // old text
  useEffect(() => { setDraft(template); }, [template]);

  async function run() {
    setBusy(true); setError(null);
    try {
      const r = await api("/api/prompts/test", {
        method: "POST",
        body: JSON.stringify({ modeId, stage, template: draft, topic })
      });
      setResult(r.rendered);
    } catch (e: any) {
      setError(e.message);
    } finally { setBusy(false); }
  }

  return (
    <div className="card p-6 mt-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="t-heading-md">Test {modeId}/{stage}</h2>
        <button className="btn-ghost" onClick={onClose}>Close</button>
      </div>
      <p className="t-caption mt-1">
        Renders with the pipeline's own variable substitution — no model calls, no cost, nothing saved.
        Variables: <span className="mono">{"{{topic}}"}</span> <span className="mono">{"{{format}}"}</span> <span className="mono">{"{{durationSeconds}}"}</span> <span className="mono">{"{{channelName}}"}</span> <span className="mono">{"{{niche}}"}</span> <span className="mono">{"{{mode}}"}</span>
      </p>
      <label className="flex flex-col gap-1.5 mt-4">
        <span className="t-caption">Sample topic</span>
        <input className="field" value={topic} onChange={e => setTopic(e.target.value)} placeholder="a topic to render with" />
      </label>
      <label className="flex flex-col gap-1.5 mt-4">
        <span className="t-caption">Template</span>
        <textarea className="field font-mono text-[12px]" rows={8} value={draft} onChange={e => setDraft(e.target.value)} />
      </label>
      <div className="flex items-center gap-3 mt-3 flex-wrap">
        <button className="btn-primary" disabled={busy} onClick={run}>{busy ? "Rendering…" : "Render"}</button>
        <button className="btn-ghost" onClick={() => onUseDraft(draft)}>Use as edit draft</button>
        {error && <span className="t-caption text-[#ff6b5e]">{error}</span>}
      </div>
      {result != null && (
        <div className="tile p-4 mt-4">
          <p className="t-caption text-[#8a8781] mb-2">rendered ({result.length} chars):</p>
          <pre className="mono text-[11px] text-[#d9d9d9] whitespace-pre-wrap break-all">{result}</pre>
        </div>
      )}
    </div>
  );
}
