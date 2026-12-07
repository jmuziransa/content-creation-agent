"use client";

import { use } from "react";
import { useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { api, useApi } from "@/lib/api";

export default function ChannelModePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell channelId={id}>
        {channel => <ModeBody channelId={id} />}
      </ChannelShell>
    </AuthGate>
  );
}

function ModeBody({ channelId }: { channelId: string }) {
  const { data, refresh } = useApi<any>(`/api/channels/${channelId}/mode`);
  const { data: catalog } = useApi<any>("/api/channels/catalog");
  const [switching, setSwitching] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [target, setTarget] = useState<{ mode_id: string; harness_id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const current = data?.current;
  const req = data?.requirementsStatus;

  async function doSwitch() {
    if (!target || !confirm) return;
    setSwitching(true);
    setError(null);
    try {
      await api(`/api/channels/${channelId}/mode`, {
        method: "POST",
        body: JSON.stringify({ ...target, confirm: true, reason: "switched from mode console" })
      });
      setMessage("Mode switched. The old triple was archived and queued jobs cancelled.");
      setTarget(null);
      setConfirm(false);
      refresh();
    } catch (e: any) {
      setError(e.message + (e.data?.detail ? ` — missing: ${e.data.detail.missing?.join(", ")}` : ""));
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className="flex flex-col gap-8 max-w-4xl">
      {/* the lock */}
      <div className="card p-6">
        <div className="flex items-center gap-3">
          <h2 className="t-heading-md">The lock</h2>
          <span className="chip chip-lime">{data?.locked ? "mode-locked" : "unlocked"}</span>
          <span className="chip">revision {data?.revisions?.length || 0}</span>
        </div>
        <div className="grid sm:grid-cols-3 gap-4 mt-5">
          <LockedTile label="Mode" value={current?.mode?.label || "—"} note={current?.mode?.id} />
          <LockedTile label="Harness" value={current?.harness?.id || "—"} note={`engine: ${current?.engine?.id}`} />
          <LockedTile label="Engine" value={current?.engine?.id || "—"} note={current?.engine?.status?.available ? "installed" : "not installed"} />
        </div>

        <h3 className="t-body-lg mt-6">Capabilities in this mode</h3>
        <div className="flex flex-wrap gap-2 mt-3">
          {Object.entries(current?.requirements || {}).map(([cap, level]: any) => (
            <span key={cap} className={`chip ${level === "forbidden" ? "chip-error" : level === "required" ? "chip-lime" : "chip-ok"}`}>
              {cap} {level === "forbidden" ? "✕" : level === "required" ? "●" : "○"}
            </span>
          ))}
        </div>

        {req && !req.ok && (
          <p className="t-caption text-[#e8b35a] mt-4">Missing required providers: {(req.missing || []).join(", ")} — the channel still runs its free path if it has one.</p>
        )}
      </div>

      {/* switch flow */}
      <div className="card p-6">
        <h2 className="t-heading-md">Switch mode</h2>
        <p className="t-caption mt-1">
          Explicit, validated: pause → check requirements → archive revision → update → cancel unstarted jobs.
          In-flight productions finish against their stored snapshot.
        </p>
        {!target && (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3 mt-5">
            {(catalog?.modes || []).map((m: any) => (
              <button key={m.id} onClick={() => setTarget({ mode_id: m.id, harness_id: m.harnesses.find((h: any) => h.default)?.id || m.harnesses[0]?.id })}
                className="tile p-4 text-left hover:border-[#4d4a46]">
                <div className="flex justify-between items-center">
                  <span className="t-body-md text-white">{m.label}</span>
                  <span className="chip">{m.costProfile}</span>
                </div>
                <p className="t-caption mt-1">{m.description}</p>
              </button>
            ))}
          </div>
        )}
        {target && (
          <div className="tile p-5 mt-4">
            <p className="t-body-md text-white">Switch to <span className="text-[#ccff00]">{target.mode_id}</span> / {target.harness_id}</p>
            <label className="flex items-center gap-3 mt-4 cursor-pointer">
              <input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} />
              <span className="t-caption">I understand: the channel pauses, the current triple is archived, and queued jobs are cancelled.</span>
            </label>
            <div className="flex gap-3 mt-4">
              <button className="btn-ghost" onClick={() => { setTarget(null); setConfirm(false); }}>Cancel</button>
              <button className="btn-primary" disabled={!confirm || switching} onClick={doSwitch}>
                {switching ? "Switching…" : "Validate & switch"}
              </button>
            </div>
            {error && <p className="text-[13px] text-[#ff6b5e] mt-3">{error}</p>}
          </div>
        )}
        {message && <p className="t-body-md text-[#9bd94e] mt-4">{message}</p>}
      </div>

      {/* revisions */}
      {data?.revisions?.length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">Mode revisions</h2>
          <table className="tbl mt-3">
            <thead><tr><th>Triple</th><th>Reason</th><th>When</th></tr></thead>
            <tbody>
              {data.revisions.map((r: any) => (
                <tr key={r.id}>
                  <td className="mono text-white">{r.mode_id}/{r.harness_id}/{r.engine_id}</td>
                  <td className="text-[#8a8781]">{r.reason}</td>
                  <td className="t-caption">{new Date(r.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function LockedTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="tile p-5">
      <div className="t-caption">{label}</div>
      <div className="t-body-lg text-white mt-1 capitalize">{value}</div>
      {note && <div className="t-caption mt-1">{note}</div>}
    </div>
  );
}
