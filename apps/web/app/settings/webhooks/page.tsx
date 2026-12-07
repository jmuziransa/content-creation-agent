"use client";

import { useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi, fmtDateTime } from "@/lib/api";

export default function WebhooksPage() {
  return <AuthGate><Webhooks /></AuthGate>;
}

function Webhooks() {
  const { data, refresh } = useApi<any>("/api/webhooks");
  const [form, setForm] = useState({ url: "", channelId: "", secret: "", description: "", events: ["publish.succeeded", "review.required"] as string[] });
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [openDeliveries, setOpenDeliveries] = useState<string | null>(null);

  const allEvents: string[] = data?.events || [];
  const hooks = data?.webhooks || [];

  async function add() {
    setError(null); setCreated(null);
    try {
      const res = await api("/api/webhooks", {
        method: "POST",
        body: JSON.stringify({
          url: form.url,
          events: form.events,
          secret: form.secret,
          description: form.description,
          channelId: form.channelId || null
        })
      });
      setCreated(res.id);
      setForm({ url: "", channelId: "", secret: "", description: "", events: ["publish.succeeded", "review.required"] });
      refresh();
    } catch (e: any) { setError(e.message); }
  }

  async function toggle(w: any) {
    await api(`/api/webhooks/${w.id}`, { method: "PATCH", body: JSON.stringify({ active: !w.active }) });
    refresh();
  }

  async function remove(w: any) {
    await api(`/api/webhooks/${w.id}`, { method: "DELETE" });
    refresh();
  }

  async function test(w: any) {
    const res = await api(`/api/webhooks/${w.id}/test`, { method: "POST" });
    if (res.queued) setOpenDeliveries(w.id);
  }

  return (
    <main className="max-w-4xl mx-auto px-6 py-10">
      <h1 className="t-heading-lg">Webhooks</h1>
      <p className="t-body-md text-[#8a8781] mt-1">
        Let external tools react to studio events. Deliveries are signed with HMAC-SHA256
        (<span className="mono">x-cca-signature: sha256=&lt;hex&gt;</span> over <span className="mono">timestamp.body</span>) and retried with backoff.
      </p>

      <div className="card p-6 mt-6">
        <h2 className="t-heading-md">Register a webhook</h2>
        <div className="flex flex-col gap-3 mt-4 max-w-xl">
          <input className="field" placeholder="https://your-service.example/hook" value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} />
          <input className="field" type="password" placeholder="signing secret (16+ chars)" value={form.secret} onChange={e => setForm({ ...form, secret: e.target.value })} />
          <input className="field" placeholder="description (optional)" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
          <input className="field" placeholder="limit to one channel id (optional — blank = all)" value={form.channelId} onChange={e => setForm({ ...form, channelId: e.target.value })} />
          <div className="flex flex-wrap gap-2 mt-1">
            {allEvents.map(ev => {
              const on = form.events.includes(ev);
              return (
                <button key={ev}
                  className={`chip cursor-pointer ${on ? "chip-ok" : ""}`}
                  onClick={() => setForm({ ...form, events: on ? form.events.filter(x => x !== ev) : [...form.events, ev] })}>
                  {ev}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-4">
            <button className="btn-primary" onClick={add}>Add webhook</button>
            {created && <span className="t-caption text-[#9bd94e]">Added — id {created.slice(0, 10)}…</span>}
            {error && <span className="t-caption text-[#ff6b5e]">{error}</span>}
          </div>
        </div>
      </div>

      {hooks.length === 0 ? (
        <p className="t-caption mt-6">No webhooks registered yet.</p>
      ) : (
        <div className="flex flex-col gap-4 mt-6">
          {hooks.map((w: any) => (
            <WebhookRow key={w.id} w={w} openDeliveries={openDeliveries === w.id}
              onToggle={() => toggle(w)} onRemove={() => remove(w)} onTest={() => test(w)}
              onOpenDeliveries={() => setOpenDeliveries(openDeliveries === w.id ? null : w.id)} />
          ))}
        </div>
      )}
    </main>
  );
}

function WebhookRow({ w, openDeliveries, onToggle, onRemove, onTest, onOpenDeliveries }: any) {
  const { data } = useApi<any>(openDeliveries ? `/api/webhooks/${w.id}/deliveries` : null);
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="min-w-0">
          <p className="text-white break-all">{w.url}</p>
          <p className="t-caption mt-0.5">{w.description || "no description"}</p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {(w.events || []).map((e: string) => <span key={e} className="chip">{e}</span>)}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`chip ${w.active ? "chip-ok" : "chip-warn"}`}>{w.active ? "active" : "paused"}</span>
          <button className="btn-secondary" onClick={onToggle}>{w.active ? "Pause" : "Resume"}</button>
          <button className="btn-secondary" onClick={onTest}>Send ping</button>
          <button className="btn-secondary" onClick={onOpenDeliveries}>Deliveries</button>
          <button className="btn-secondary" onClick={onRemove}>Delete</button>
        </div>
      </div>
      {openDeliveries && (
        <div className="mt-4">
          {(data?.deliveries || []).length === 0 ? (
            <p className="t-caption">No deliveries yet.</p>
          ) : (
            <table className="tbl">
              <thead><tr><th>When</th><th>Event</th><th>Status</th><th>Attempts</th><th>HTTP</th><th>Error</th></tr></thead>
              <tbody>
                {(data?.deliveries || []).map((d: any) => (
                  <tr key={d.id}>
                    <td className="t-caption">{fmtDateTime(d.created_at)}</td>
                    <td><span className="chip">{d.event}</span></td>
                    <td>{d.status === "delivered" ? <span className="chip chip-ok">delivered</span> : d.status === "dead" ? <span className="chip chip-warn">dead</span> : <span className="chip">{d.status}</span>}</td>
                    <td className="t-caption">{d.attempts}</td>
                    <td className="t-caption">{d.response_status ?? "—"}</td>
                    <td className="t-caption max-w-48 truncate">{d.last_error || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
