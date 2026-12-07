"use client";

import { use } from "react";
import { useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { api, useApi } from "@/lib/api";

export default function ChannelSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell channelId={id}>
        {channel => <ChannelSettingsBody channelId={id} channel={channel} />}
      </ChannelShell>
    </AuthGate>
  );
}

function ChannelSettingsBody({ channelId, channel }: { channelId: string; channel: any }) {
  const { data: platforms } = useApi<any>(`/api/channels/${channelId}/platforms`);
  const { data: flagsData, refresh: refreshFlags } = useApi<any>(`/api/channels/${channelId}/flags`);
  const [patch, setPatch] = useState({ name: channel.name, description: channel.description || "" });
  const [status, setStatus] = useState(channel.status);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [oauth, setOauth] = useState({ clientId: "", clientSecret: "" });
  const [oauthUrl, setOauthUrl] = useState<string | null>(null);
  const [newFlag, setNewFlag] = useState({ flag: "", enabled: true });
  const [importState, setImportState] = useState<{ busy: boolean; result: string | null; error: string | null }>({ busy: false, result: null, error: null });

  async function save() {
    setSaved(null);
    setError(null);
    try {
      await api(`/api/channels/${channelId}`, {
        method: "PATCH",
        body: JSON.stringify({ ...patch, status })
      });
      setSaved("Saved.");
    } catch (e: any) { setError(e.message); }
  }

  async function connectYouTube() {
    setError(null);
    try {
      const res = await api(`/api/channels/${channelId}/platforms/youtube/connect`, {
        method: "POST",
        body: JSON.stringify({ clientId: oauth.clientId, clientSecret: oauth.clientSecret })
      });
      setOauthUrl(res.url);
    } catch (e: any) { setError(e.message); }
  }

  async function putFlag() {
    setError(null);
    try {
      await api(`/api/channels/${channelId}/flags`, { method: "PUT", body: JSON.stringify(newFlag) });
      setNewFlag({ flag: "", enabled: true });
      refreshFlags();
    } catch (e: any) { setError(e.message); }
  }

  async function toggleFlag(f: any) {
    await api(`/api/channels/${channelId}/flags`, { method: "PUT", body: JSON.stringify({ flag: f.flag, enabled: !f.enabled }) });
    refreshFlags();
  }

  async function deleteFlag(f: any) {
    await api(`/api/channels/${channelId}/flags/${encodeURIComponent(f.flag)}`, { method: "DELETE" });
    refreshFlags();
  }

  function exportConfig() {
    window.open(`/api/channels/${channelId}/export`, "_blank");
  }

  async function importConfig(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportState({ busy: true, result: null, error: null });
    try {
      const bundle = JSON.parse(await file.text());
      const res = await api("/api/channels/import", {
        method: "POST",
        body: JSON.stringify({ ...bundle, name_suffix: ` (clone of ${channel.name})` })
      });
      setImportState({ busy: false, result: `Cloned as "${res.name}" (${res.bound_providers?.length || 0} providers bound${res.missing_providers?.length ? `, ${res.missing_providers.length} unavailable` : ""})`, error: null });
    } catch (err: any) {
      setImportState({ busy: false, result: null, error: err.message });
    }
    e.target.value = "";
  }

  const accounts = platforms?.accounts || [];
  const adapters = platforms?.adapters || [];

  return (
    <div className="flex flex-col gap-8 max-w-3xl">
      {/* basics */}
      <div className="card p-6">
        <h2 className="t-heading-md">Channel settings</h2>
        <div className="flex flex-col gap-4 mt-5">
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Name</span>
            <input className="field" value={patch.name} onChange={e => setPatch({ ...patch, name: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Description</span>
            <textarea className="field" rows={2} value={patch.description} onChange={e => setPatch({ ...patch, description: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1.5 max-w-56">
            <span className="t-caption">Status</span>
            <select className="field" value={status} onChange={e => setStatus(e.target.value)}>
              {["active", "paused", "draft", "archived"].map(s => <option key={s}>{s}</option>)}
            </select>
          </label>
          <div className="flex items-center gap-4">
            <button className="btn-primary" onClick={save}>Save changes</button>
            {saved && <span className="t-caption text-[#9bd94e]">{saved}</span>}
            {error && <span className="t-caption text-[#ff6b5e]">{error}</span>}
          </div>
        </div>
      </div>

      {/* feature flags */}
      <div className="card p-6">
        <h2 className="t-heading-md">Feature flags</h2>
        <p className="t-caption mt-1">Roll new harnesses and experiments out to this channel only, before anyone else sees them.</p>
        <div className="flex flex-col gap-2 mt-4">
          {(flagsData?.flags || []).length === 0 && <p className="t-caption">No flags set on this channel.</p>}
          {(flagsData?.flags || []).map((f: any) => (
            <div key={f.flag} className="tile p-3 flex items-center justify-between gap-4">
              <span className="mono t-caption">{f.flag}</span>
              <div className="flex items-center gap-2">
                <span className={`chip ${f.enabled ? "chip-ok" : ""}`}>{f.enabled ? "on" : "off"}</span>
                <button className="btn-secondary" onClick={() => toggleFlag(f)}>{f.enabled ? "Disable" : "Enable"}</button>
                <button className="btn-secondary" onClick={() => deleteFlag(f)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 mt-4 max-w-xl">
          <input className="field" placeholder="flag name (e.g. new_thumbnails_v2)" value={newFlag.flag} onChange={e => setNewFlag({ ...newFlag, flag: e.target.value })} />
          <button className="btn-secondary whitespace-nowrap" onClick={() => setNewFlag({ ...newFlag, enabled: !newFlag.enabled })}>{newFlag.enabled ? "starts ON" : "starts OFF"}</button>
          <button className="btn-primary whitespace-nowrap" onClick={putFlag}>Add flag</button>
        </div>
      </div>

      {/* config export / import */}
      <div className="card p-6">
        <h2 className="t-heading-md">Clone this channel</h2>
        <p className="t-caption mt-1">
          Export the whole setup (mode lock, formats, targets, settings, flags, provider bindings) as a JSON bundle — secrets are
          never included. Import creates a new channel from a bundle.
        </p>
        <div className="flex flex-wrap items-center gap-3 mt-4">
          <button className="btn-secondary" onClick={exportConfig}>Export config</button>
          <label className="btn-secondary cursor-pointer">
            {importState.busy ? "Importing…" : "Import bundle"}
            <input type="file" accept="application/json" className="hidden" onChange={importConfig} />
          </label>
          {importState.result && <span className="t-caption text-[#9bd94e]">{importState.result}</span>}
          {importState.error && <span className="t-caption text-[#ff6b5e]">{importState.error}</span>}
        </div>
      </div>

      {/* platform accounts */}
      <div className="card p-6">
        <h2 className="t-heading-md">Platform accounts</h2>
        <div className="flex flex-wrap gap-2 mt-4">
          {adapters.map((a: any) => (
            <span key={a.platform} className={`chip ${a.live ? "chip-ok" : "chip-warn"}`}>
              {a.label}{a.live ? "" : ` — ${a.requirement}`}
            </span>
          ))}
        </div>

        {accounts.length > 0 ? (
          <table className="tbl mt-4">
            <thead><tr><th>Platform</th><th>Account</th><th>Status</th></tr></thead>
            <tbody>
              {accounts.map((a: any) => (
                <tr key={a.id}>
                  <td className="capitalize text-white">{a.platform}</td>
                  <td>{a.display_name || a.external_id}</td>
                  <td><span className="chip chip-ok">{a.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="t-caption mt-3">No accounts connected. Publishing targets stay queued-retryable until one connects.</p>
        )}

        {/* YouTube OAuth */}
        <details className="tile p-4 mt-5">
          <summary className="t-body-md text-white cursor-pointer">Connect YouTube (your own Google Cloud OAuth client)</summary>
          <div className="flex flex-col gap-3 mt-4 max-w-md">
            <input className="field" placeholder="Google OAuth client id" value={oauth.clientId} onChange={e => setOauth({ ...oauth, clientId: e.target.value })} />
            <input className="field" type="password" placeholder="client secret" value={oauth.clientSecret} onChange={e => setOauth({ ...oauth, clientSecret: e.target.value })} />
            <button className="btn-secondary" onClick={connectYouTube}>Generate consent URL</button>
            {oauthUrl && (
              <a className="a-lime break-all text-[12px]" href={oauthUrl} target="_blank" rel="noreferrer">Open Google consent →</a>
            )}
            <p className="t-caption">
              Create a Desktop-app OAuth client in Google Cloud Console with the YouTube Data API enabled,
              add your Google account as a test user, then complete the consent flow.
            </p>
          </div>
        </details>
      </div>
    </div>
  );
}
