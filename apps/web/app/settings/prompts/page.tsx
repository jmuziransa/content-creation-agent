"use client";

import { useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi, fmtDateTime } from "@/lib/api";

export default function PromptsPage() {
  return <AuthGate><Prompts /></AuthGate>;
}

function Prompts() {
  const [modeId, setModeId] = useState("kinetic");
  const { data, refresh } = useApi<any>(`/api/prompts?modeId=${modeId}`);
  const { data: golden, refresh: refreshGolden } = useApi<any>(`/api/prompts/golden?modeId=${modeId}`);
  const stages: string[] = data?.stages || [];
  const modes: string[] = data?.modes || [];
  const prompts = data?.prompts || [];
  const [edit, setEdit] = useState<{ stage: string; template: string } | null>(null);
  const [runResult, setRunResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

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
    await api(`/api/prompts/${id}/activate`, { method: "POST" });
    refresh();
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
    <main className="max-w-4xl mx-auto px-6 py-10">
      <h1 className="t-heading-lg">Prompt registry</h1>
      <p className="t-body-md text-[#8a8781] mt-1">
        Versioned prompts per mode and stage — reproducibility when models change. The active version drives script generation;
        golden samples regression-check a template before you trust it.
      </p>

      <div className="flex flex-wrap items-center gap-2 mt-6">
        {modes.map(m => (
          <button key={m} className={`chip cursor-pointer ${m === modeId ? "chip-ok" : ""}`} onClick={() => { setModeId(m); setEdit(null); setRunResult(null); }}>
            {m}
          </button>
        ))}
      </div>

      {stages.map(stage => (
        <div key={stage} className="card p-5 mt-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="t-heading-md">{stage}</h2>
            {!(grouped[stage] || []).some(p => p.is_active) && (
              <span className="chip chip-warn">no active version — pipeline uses the bundled default</span>
            )}
          </div>
          {(grouped[stage] || []).length === 0 ? (
            <p className="t-caption mt-2">No versions yet.</p>
          ) : (
            <table className="tbl mt-3">
              <thead><tr><th>Version</th><th>Name</th><th>Template</th><th>State</th><th>Updated</th><th></th></tr></thead>
              <tbody>
                {(grouped[stage] || []).map(p => (
                  <tr key={p.id}>
                    <td className="mono t-caption">v{p.version}</td>
                    <td>{p.name}</td>
                    <td className="t-caption max-w-72 truncate">{p.template.slice(0, 80)}…</td>
                    <td>{p.is_active ? <span className="chip chip-ok">active</span> : <button className="chip cursor-pointer" onClick={() => activate(p.id)}>activate</button>}</td>
                    <td className="t-caption">{fmtDateTime(p.updated_at)}</td>
                    <td><button className="chip cursor-pointer" onClick={() => setEdit({ stage, template: p.template })}>edit as new</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}

      {edit && (
        <div className="card p-6 mt-4">
          <h2 className="t-heading-md">New {modeId}/{edit.stage} version</h2>
          <p className="t-caption mt-1">Saving creates a new version and activates it. Variables: <span className="mono">{"{{topic}}"}</span> <span className="mono">{"{{format}}"}</span> <span className="mono">{"{{durationSeconds}}"}</span> <span className="mono">{"{{channelName}}"}</span> <span className="mono">{"{{niche}}"}</span> <span className="mono">{"{{mode}}"}</span></p>
          <textarea className="field mt-3 font-mono text-[12px]" rows={10} value={edit.template} onChange={e => setEdit({ ...edit, template: e.target.value })} />
          <div className="flex items-center gap-4 mt-3">
            <button className="btn-primary" onClick={save}>Save + activate</button>
            <button className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button>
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
    </main>
  );
}
