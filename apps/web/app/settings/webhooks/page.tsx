"use client";

import { useState } from "react";
import { api, useApi, fmtDateTime } from "@/lib/api";
import { Skeleton, ErrorBox, Empty } from "@/components/states";

// Webhooks (plan §20.10): queue an endpoint + event list; deliveries are
// signed with a per-webhook secret and retried with backoff. This surface
// existed only as API + CLI before — the README pointed at a Settings
// page that never shipped. Same pattern as Providers: list, create,
// toggle, test, inspect deliveries.

const KNOWN_EVENTS = [
  "review.required", "review.approved", "review.rejected",
  "publish.completed", "publish.failed", "job.dead", "ping"
];

export default function WebhooksPage() {
  const { data, refresh, loading, error } = useApi<any>("/api/webhooks");
  const hooks: any[] = data?.webhooks || [];
  const events: string[] = data?.events || [];

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ url: "", description: "", channelId: "", secret: "" });
  const [chosen, setChosen] = useState<string[]>(["review.required", "publish.completed", "publish.failed"]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [created, setCreated] = useState<any>(null);

  async function create() {
    setBusy(true);
    setActionError(null);
    try {
      const res = await api("/api/webhooks", {
        method: "POST",
        body: JSON.stringify({
          url: form.url.trim(),
          description: form.description.trim() || null,
          channelId: form.channelId.trim() || null,
          events: chosen,
          secret: form.secret || undefined
        })
      });
      setAdding(false);
      setForm({ url: "", description: "", channelId: "", secret: "" });
      setCreated(res);
      refresh();
    } catch (e: any) {
      setActionError(e.message);
    } finally { setBusy(false); }
  }

  async function toggle(h: any) {
    setActionError(null);
    try {
      await api(`/api/webhooks/${h.id}`, { method: "PATCH", body: JSON.stringify({ active: !h.active }) });
      refresh();
    } catch (e: any) { setActionError(e.message); }
  }

  async function test(h: any) {
    setActionError(null);
    try {
      await api(`/api/webhooks/${h.id}/test`, { method: "POST" });
      refresh();
    } catch (e: any) { setActionError(e.message); }
  }

  async function remove(h: any) {
    setActionError(null);
    try {
      await api(`/api/webhooks/${h.id}`, { method: "DELETE" });
      refresh();
    } catch (e: any) { setActionError(e.message); }
  }

  return (
    <div>
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <h2 className="t-heading-md">Webhooks</h2>
          <p className="t-body-md text-ink-subdued mt-1 max-w-xl">
            Every delivery is signed (sha256 of body + timestamp with the webhook secret) and retried with backoff;
            failed deliveries dead-letter after the retry budget. Admin-only — an editor cannot exfiltrate event data.
          </p>
        </div>
        <button className="btn-primary" onClick={() => setAdding(a => !a)}>+ Add webhook</button>
      </div>

      <div className="mt-4"><ErrorBox error={error || actionError} onRetry={refresh} /></div>

      {adding && (
        <div className="card p-6 mt-6">
          <h3 className="t-body-lg">New webhook</h3>
          <div className="flex flex-col gap-4 mt-4 max-w-2xl">
            <label className="flex flex-col gap-1.5">
              <span className="t-caption">Endpoint URL (must be https and publicly reachable)</span>
              <input className="field" placeholder="https://example.com/hooks/cca" value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} />
            </label>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="t-caption">Description</span>
                <input className="field" placeholder="n8n automation" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="t-caption">Channel scope (blank = every channel)</span>
                <input className="field" placeholder="channel id (optional)" value={form.channelId} onChange={e => setForm({ ...form, channelId: e.target.value })} />
              </label>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="t-caption">Signing secret (optional — one is generated if blank, shown once)</span>
              <input className="field" type="password" placeholder="leave blank to auto-generate" value={form.secret} onChange={e => setForm({ ...form, secret: e.target.value })} />
            </label>
            <div>
              <span className="t-caption block mb-2">Events</span>
              <div className="flex flex-wrap gap-2">
                {(events.length ? events : KNOWN_EVENTS).map(ev => (
                  <button
                    key={ev}
                    type="button"
                    className={`chip cursor-pointer ${chosen.includes(ev) ? "chip-ok" : ""}`}
                    onClick={() => setChosen(c => c.includes(ev) ? c.filter(x => x !== ev) : [...c, ev])}
                  >
                    {ev}
                  </button>
                ))}
              </div>
            </div>
            {actionError && <p role="alert" className="text-[13px] text-error">{actionError}</p>}
            <div className="flex gap-3">
              <button className="btn-primary" disabled={busy || !form.url.trim() || !chosen.length} onClick={create}>
                {busy ? "Creating…" : "Create webhook"}
              </button>
              <button className="btn-ghost" onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {created?.secret && (
        <div className="card p-4 mt-4 border-ok">
          <p className="t-body-md text-white">Signing secret (shown once):</p>
          <code className="mono text-primary break-all block mt-1">{created.secret}</code>
          <p className="t-caption mt-1">Store it now — it is encrypted at rest and never returned again.</p>
        </div>
      )}

      <div className="mt-8">
        {loading && hooks.length === 0 ? (
          <Skeleton rows={3} />
        ) : hooks.length === 0 ? (
          <Empty
            title="No webhooks yet"
            hint="Queue an endpoint to react to reviews, publishes and job deaths from outside the studio."
          />
        ) : (
          <div className="flex flex-col gap-4">
            {hooks.map((h: any) => <WebhookRow key={h.id} h={h} onToggle={toggle} onTest={test} onRemove={remove} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function WebhookRow({ h, onToggle, onTest, onRemove }: { h: any; onToggle: (h: any) => void; onTest: (h: any) => void; onRemove: (h: any) => void }) {
  const [open, setOpen] = useState(false);
  const { data: deliveries, refresh } = useApi<any>(open ? `/api/webhooks/${h.id}/deliveries` : null);
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`chip ${h.active ? "chip-ok" : "chip-warn"}`}>{h.active ? "active" : "paused"}</span>
            {h.channel_id && <span className="chip">channel-scoped</span>}
            <span className="t-body-md text-white break-all">{h.url}</span>
          </div>
          {h.description && <p className="t-caption mt-1">{h.description}</p>}
          <div className="flex flex-wrap gap-1.5 mt-2">
            {(h.events || []).map((ev: string) => <span key={ev} className="chip">{ev}</span>)}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button className="btn-secondary" onClick={() => onTest(h)}>Test ping</button>
          <button className="btn-secondary" onClick={() => onToggle(h)}>{h.active ? "Pause" : "Activate"}</button>
          <button className="btn-ghost" onClick={() => { setOpen(o => !o); if (!open) setTimeout(refresh, 0); }}>
            {open ? "Hide deliveries" : "Deliveries"}
          </button>
          <button className="btn-ghost text-error" onClick={() => onRemove(h)}>Delete</button>
        </div>
      </div>
      {open && (
        <div className="mt-4">
          {(deliveries?.deliveries || []).length === 0 ? (
            <p className="t-caption">No deliveries yet — the test ping is a real signed delivery.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>When</th><th>Event</th><th>Status</th><th>Attempts</th><th>Response</th><th>Error</th></tr></thead>
                <tbody>
                  {(deliveries?.deliveries || []).map((d: any) => (
                    <tr key={d.id}>
                      <td className="t-caption">{fmtDateTime(d.created_at)}</td>
                      <td className="mono">{d.event}</td>
                      <td><span className={`chip ${d.status === "delivered" ? "chip-ok" : d.status === "dead" ? "chip-error" : "chip-warn"}`}>{d.status}</span></td>
                      <td className="mono">{d.attempts}</td>
                      <td className="mono">{d.response_status ?? "—"}</td>
                      <td className="t-caption max-w-56 truncate">{d.last_error || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
