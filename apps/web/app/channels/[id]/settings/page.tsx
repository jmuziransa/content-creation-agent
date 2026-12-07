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
  const [patch, setPatch] = useState({ name: channel.name, description: channel.description || "" });
  const [status, setStatus] = useState(channel.status);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [oauth, setOauth] = useState({ clientId: "", clientSecret: "" });
  const [oauthUrl, setOauthUrl] = useState<string | null>(null);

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
