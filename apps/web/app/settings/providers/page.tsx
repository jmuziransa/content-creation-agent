"use client";

import { useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi, timeAgo } from "@/lib/api";

export default function ProvidersPage() {
  return <AuthGate><Providers /></AuthGate>;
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

  async function create() {
    setError(null);
    try {
      await api("/api/providers", { method: "POST", body: JSON.stringify(form) });
      setAdding(false);
      refresh();
    } catch (e: any) { setError(e.message); }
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

  async function remove(id: string) {
    await api(`/api/providers/${id}`, { method: "DELETE" }).catch(() => {});
    refresh();
  }

  const caps = Object.keys(catalog);

  return (
    <main className="max-w-5xl mx-auto px-6 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="t-heading-lg">Providers</h1>
          <p className="t-body-md text-[#8a8781] mt-1">Global configs, encrypted at rest. Secrets are never returned by the API.</p>
        </div>
        <button className="btn-primary" onClick={() => setAdding(a => !a)}>+ Add provider</button>
      </div>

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
            <button className="btn-primary" onClick={create}>Create</button>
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
                {rows.map((p: any) => (
                  <div key={p.id} className="card p-5 flex items-center justify-between gap-4 flex-wrap">
                    <div className="min-w-0">
                      <div className="t-body-md text-white">
                        {p.label || p.provider_id}
                        <span className="t-caption ml-2">{p.provider_id}{p.model ? ` · ${p.model}` : ""}</span>
                      </div>
                      <div className="t-caption mt-1">
                        {p.secret_hint ? `secret ${p.secret_hint} · ` : "no secret needed · "}
                        health: <span className={p.health === "ok" ? "text-[#9bd94e]" : p.health === "failing" ? "text-[#ff6b5e]" : "text-[#e8b35a]"}>{p.health || "unconfigured"}</span>
                        {p.latency_ms ? ` · ${p.latency_ms}ms` : ""}
                        {p.last_error ? ` · ${String(p.last_error).slice(0, 60)}` : ""}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button className="btn-ghost" disabled={busyId === p.id} onClick={() => test(p.id)}>
                        {busyId === p.id ? "testing…" : "Test"}
                      </button>
                      <button className="btn-ghost" onClick={() => remove(p.id)}>Remove</button>
                    </div>
                  </div>
                ))}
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
    </main>
  );
}
