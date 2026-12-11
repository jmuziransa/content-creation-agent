"use client";

import { useState } from "react";
import { api, useApi, timeAgo } from "@/lib/api";

// Providers (global configs, encrypted at rest). QA round 2: health is now a
// colored dot with a meaningful label — "ready · no key needed" for free
// providers instead of a confusing "unconfigured" — plus a one-click
// "Test all free providers" sweep and a last-tested timestamp per row.

export default function ProvidersPage() {
  return <Providers />;
}

function Providers() {
  const { data, refresh } = useApi<any>("/api/providers");
  const providers = data?.providers || [];
  const catalog = data?.catalog || {};
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ capability: "text", providerId: "template", label: "", model: "", baseUrl: "", secret: "", priority: 100 });
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<any>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [sweep, setSweep] = useState<{ done: number; total: number; ok: number } | null>(null);

  async function create() {
    setCreating(true);
    setError(null);
    try {
      await api("/api/providers", { method: "POST", body: JSON.stringify(form) });
      setAdding(false);
      setForm(f => ({ ...f, label: "", model: "", baseUrl: "", secret: "" }));
      refresh();
    } catch (e: any) { setError(e.message); }
    finally { setCreating(false); }
  }

  async function test(id: string) {
    setBusyId(id);
    setTestResult(null);
    try {
      setTestResult(await api(`/api/providers/${id}/test`, { method: "POST" }));
    } catch (e: any) {
      setTestResult({ ok: false, error: e.message });
    } finally { setBusyId(null); }
  }

  function meta(p: any) {
    return (catalog[p.capability] || []).find((c: any) => c.id === p.provider_id);
  }

  // QA round 2: exercise every free provider once, sequentially — proves the
  // $0 pipeline actually works on this box without clicking N times.
  async function testAllFree() {
    const freeIds = providers.filter((p: any) => meta(p)?.free).map((p: any) => p.id);
    if (!freeIds.length) return;
    setSweep({ done: 0, total: freeIds.length, ok: 0 });
    let ok = 0;
    for (let i = 0; i < freeIds.length; i++) {
      try {
        const r = await api(`/api/providers/${freeIds[i]}/test`, { method: "POST" });
        if (r.ok) ok++;
      } catch { /* counts as failed */ }
      setSweep({ done: i + 1, total: freeIds.length, ok });
    }
    refresh();
  }

  async function remove(id: string) {
    await api(`/api/providers/${id}`, { method: "DELETE" }).catch(() => {});
    refresh();
  }

  const caps = Object.keys(catalog);

  return (
    <div>
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h2 className="t-heading-md">Providers</h2>
          <p className="t-body-md text-[#8a8781] mt-1">Global configs, encrypted at rest. Secrets are never returned by the API.</p>
        </div>
        <div className="flex items-center gap-3">
          <button className="btn-secondary" disabled={Boolean(sweep && sweep.done < sweep.total)} onClick={testAllFree}>
            {sweep && sweep.done < sweep.total
              ? `Testing ${sweep.done}/${sweep.total}…`
              : "Test all free providers"}
          </button>
          <button className="btn-primary" onClick={() => setAdding(a => !a)}>+ Add provider</button>
        </div>
      </div>

      {sweep && sweep.done >= sweep.total && (
        <div className={`card p-4 mt-6 ${sweep.ok === sweep.total ? "border-[#9bd94e]" : "border-[#e8b35a]"}`}>
          <span className={`chip ${sweep.ok === sweep.total ? "chip-ok" : "chip-warn"}`}>
            {sweep.ok}/{sweep.total} free providers healthy
          </span>
          <span className="t-caption ml-3">
            {sweep.ok === sweep.total
              ? "the $0 pipeline is fully working on this server"
              : "some free providers failed — check their rows below (edge-tts needs its python package, templates run locally)"}
          </span>
        </div>
      )}

      {testResult && (
        <div className={`card p-4 mt-6 ${testResult.ok ? "border-[#9bd94e]" : "border-[#ff6b5e]"}`}>
          <span className={`chip ${testResult.ok ? "chip-ok" : "chip-error"}`}>{testResult.ok ? "connection ok" : "failed"}</span>
          <span className="t-caption ml-3">
            {testResult.latencyMs}ms {testResult.error ? `· ${testResult.error}` : testResult.detail ? `· ${testResult.detail}` : ""}
          </span>
        </div>
      )}

      {adding && (
        <div className="card p-6 mt-6">
          <h2 className="t-heading-md">New provider config</h2>
          <div className="grid sm:grid-cols-2 gap-4 mt-4">
            <label className="flex flex-col gap-1.5">
              <span className="t-caption">Capability</span>
              <select className="field" value={form.capability} onChange={e => setForm({ ...form, capability: e.target.value, providerId: (catalog[e.target.value] || [])[0]?.id || "" })}>
                {caps.map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="t-caption">Provider</span>
              <select className="field" value={form.providerId} onChange={e => setForm({ ...form, providerId: e.target.value })}>
                {(catalog[form.capability] || []).map((p: any) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="t-caption">Model (optional)</span>
              <input className="field" value={form.model} onChange={e => setForm({ ...form, model: e.target.value })} placeholder="llama3.3 / gpt-4o-mini / …" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="t-caption">Base URL (local/OpenAI-compatible)</span>
              <input className="field" value={form.baseUrl} onChange={e => setForm({ ...form, baseUrl: e.target.value })} placeholder="http://127.0.0.1:11434/v1" />
            </label>
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="t-caption">Secret / API key (encrypted at rest, never shown again)</span>
              <input className="field" type="password" value={form.secret} onChange={e => setForm({ ...form, secret: e.target.value })} />
            </label>
          </div>
          {error && <p className="text-[13px] text-[#ff6b5e] mt-3">{error}</p>}
          <div className="flex gap-3 mt-4">
            <button className="btn-primary" disabled={creating} onClick={create}>
              {creating ? "Creating…" : "Create"}
            </button>
            <button className="btn-ghost" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4 mt-8">
        {caps.map(cap => {
          const rows = providers.filter((p: any) => p.capability === cap);
          if (!rows.length) return null;
          return (
            <section key={cap}>
              <h2 className="t-body-lg capitalize">{cap}</h2>
              <div className="flex flex-col gap-3 mt-3">
                {rows.map((p: any) => <ProviderRow key={p.id} p={p} isFree={Boolean(meta(p)?.free)}
                  busy={busyId === p.id} onTest={test} onRemove={remove} />)}
              </div>
            </section>
          );
        })}
      </div>

      <p className="t-caption mt-10">
        Free defaults (Local Script Templates, Edge-TTS, procedural music) cover a complete
        $0 pipeline. Add paid keys per capability as channels need them — the mode lock
        filters what a channel can even resolve.
      </p>
    </div>
  );
}

/* One provider row: green/amber/red dot + honest label + last-tested stamp */

function ProviderRow({ p, isFree, busy, onTest, onRemove }: {
  p: any; isFree: boolean; busy: boolean;
  onTest: (id: string) => void; onRemove: (id: string) => void;
}) {
  // health dot + label (QA round 2):
  //   ok          → green "ready"
  //   failing      → red "failing" + the error
  //   unconfigured → free provider: green "ready · no key needed" (nothing to
  //                  configure), keyed provider: amber "needs configuration"
  const state =
    p.health === "ok" ? { dot: "bg-[#9bd94e]", label: "ready", cls: "text-[#9bd94e]" } :
    p.health === "failing" ? { dot: "bg-[#ff6b5e]", label: "failing", cls: "text-[#ff6b5e]" } :
    isFree ? { dot: "bg-[#9bd94e]", label: "ready · no key needed", cls: "text-[#9bd94e]" } :
    { dot: "bg-[#e8b35a]", label: "needs configuration", cls: "text-[#e8b35a]" };

  return (
    <div className="card p-5 flex items-center justify-between gap-4 flex-wrap">
      <div className="min-w-0">
        <div className="t-body-md text-white">
          {p.label || p.provider_id}
          <span className="t-caption ml-2">{p.provider_id}{p.model ? ` · ${p.model}` : ""}</span>
        </div>
        <div className="t-caption mt-1 flex items-center gap-1.5 flex-wrap">
          <span className={`inline-block w-2 h-2 rounded-full ${state.dot}`} aria-label={state.label} />
          <span className={state.cls}>{state.label}</span>
          {p.secret_hint && <span>· secret {p.secret_hint}</span>}
          {p.latency_ms ? <span> · {p.latency_ms}ms</span> : ""}
          {p.last_error ? <span className="text-[#ff6b6b]" title={String(p.last_error)}> · {String(p.last_error).slice(0, 60)}</span> : ""}
          <span className="text-[#8a8781]"> · tested {p.last_checked_at ? timeAgo(p.last_checked_at) : "never"}</span>
        </div>
      </div>
      <div className="flex gap-2">
        <button className="btn-ghost" disabled={busy} onClick={() => onTest(p.id)}>
          {busy ? "testing…" : "Test"}
        </button>
        <button className="btn-ghost" onClick={() => onRemove(p.id)}>Remove</button>
      </div>
    </div>
  );
}
