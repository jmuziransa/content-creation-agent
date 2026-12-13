"use client";

import { use } from "react";
import { useEffect, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { api, useApi, fmt } from "@/lib/api";

// Channel settings — everything configurable for one channel, split into
// categories (was: Basics page + Mode page + Guardrails page).

const SECTIONS = ["basics", "mode", "formats", "guardrails", "platforms", "flags", "clone"] as const;
type Section = typeof SECTIONS[number];
const SECTION_LABELS: Record<Section, string> = {
  basics: "Basics",
  mode: "Mode & Engine",
  formats: "Formats",
  guardrails: "Guardrails",
  platforms: "Platforms",
  flags: "Feature flags",
  clone: "Clone"
};

export default function ChannelSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [section, setSection] = useState<Section>("basics");
  return (
    <AuthGate>
      <ChannelShell key={id} channelId={id}>
        {channel => (
          <div className="flex flex-col lg:flex-row gap-8">
            {/* section nav */}
            <nav className="lg:w-56 shrink-0 flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
              {SECTIONS.map(s => (
                <button
                  key={s}
                  onClick={() => setSection(s)}
                  className={`whitespace-nowrap text-left px-4 py-2.5 rounded-lg t-body-md ${section === s ? "bg-canvas-deep text-white" : "text-ink-subdued hover:text-on-canvas-subdued hover:bg-canvas-deep"}`}
                >
                  {SECTION_LABELS[s]}
                </button>
              ))}
            </nav>

            <div className="flex-1 min-w-0 max-w-3xl">
              {section === "basics" && <Basics channelId={id} channel={channel} />}
              {section === "mode" && <ModeEngine channelId={id} />}
              {section === "formats" && <Formats channelId={id} />}
              {section === "guardrails" && <Guardrails channelId={id} />}
              {section === "platforms" && <Platforms channelId={id} />}
              {section === "flags" && <Flags channelId={id} />}
              {section === "clone" && <Clone channelId={id} channel={channel} />}
            </div>
          </div>
        )}
      </ChannelShell>
    </AuthGate>
  );
}

/* ── Basics ─────────────────────────────────────────────────────────── */

function Basics({ channelId, channel }: { channelId: string; channel: any }) {
  const [patch, setPatch] = useState({ name: channel.name, description: channel.description || "" });
  const [status, setStatus] = useState(channel.status);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaved(null);
    setError(null);
    try {
      await api(`/api/channels/${channelId}`, { method: "PATCH", body: JSON.stringify({ ...patch, status }) });
      setSaved("Saved.");
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div className="card p-6">
      <h2 className="t-heading-md">Basics</h2>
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
          {saved && <span className="t-caption text-ok">{saved}</span>}
          {error && <span role="alert" className="t-caption text-error">{error}</span>}
        </div>
      </div>
    </div>
  );
}

/* ── Mode & Engine (each mode is its own engine) ────────────────────── */

function ModeEngine({ channelId }: { channelId: string }) {
  const { data, refresh } = useApi<any>(`/api/channels/${channelId}/mode`);
  const { data: catalog } = useApi<any>("/api/channels/catalog");
  const [switching, setSwitching] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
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
        body: JSON.stringify({ mode_id: target, confirm: true, reason: "switched from channel settings" })
      });
      setMessage("Mode switched. The old lock was archived and queued jobs cancelled.");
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
    <div className="flex flex-col gap-6">
      <div className="card p-6">
        <div className="flex items-center gap-3">
          <h2 className="t-heading-md">Mode & Engine</h2>
          <span className="chip chip-lime">{data?.locked ? "mode-locked" : "unlocked"}</span>
          <span className="chip">revision {data?.revisions?.length || 0}</span>
        </div>
        <p className="t-caption mt-2">Each mode is its own engine — selecting a mode selects its engine. Switching archives the current lock and cancels queued jobs.</p>
        <div className="grid sm:grid-cols-2 gap-4 mt-5">
          <div className="tile p-5">
            <div className="t-caption">Mode</div>
            <div className="t-body-lg text-white mt-1">{current?.mode?.label || "—"}</div>
            <div className="t-caption mt-1">{current?.mode?.id}</div>
          </div>
          <div className="tile p-5">
            <div className="t-caption">Engine</div>
            <div className="t-body-lg text-white mt-1 capitalize">{current?.engine?.id || "—"}</div>
            <div className="t-caption mt-1">{current?.engine?.status?.available ? "installed" : (current?.engine?.status?.reason || "not installed")}</div>
          </div>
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
          <p className="t-caption text-warn mt-4">Missing required providers: {(req.missing || []).join(", ")} — the channel still runs its free path if it has one.</p>
        )}
      </div>

      <div className="card p-6">
        <h2 className="t-heading-md">Switch mode</h2>
        <p className="t-caption mt-1 mb-4">Explicit, validated: pause → check requirements → archive revision → update → cancel unstarted jobs.</p>
        {!target && (
          <div className="grid sm:grid-cols-2 gap-3">
            {(catalog?.modes || []).map((m: any) => (
              <button key={m.id} onClick={() => setTarget(m.id)} className="tile p-4 text-left hover:border-hairline-warm">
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
          <div className="tile p-5">
            <p className="t-body-md text-white">Switch to <span className="text-primary">{target.replace(/_/g, " ")}</span></p>
            <label className="flex items-center gap-3 mt-4 cursor-pointer">
              <input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} />
              <span className="t-caption">I understand: the channel pauses, the current engine is archived, and queued jobs are cancelled.</span>
            </label>
            <div className="flex gap-3 mt-4">
              <button className="btn-ghost" onClick={() => { setTarget(null); setConfirm(false); }}>Cancel</button>
              <button className="btn-primary" disabled={!confirm || switching} onClick={doSwitch}>
                {switching ? "Switching…" : "Validate & switch"}
              </button>
            </div>
            {error && <p role="alert" className="text-[13px] text-error mt-3">{error}</p>}
          </div>
        )}
        {message && <p className="t-body-md text-ok mt-4">{message}</p>}
      </div>

      {data?.revisions?.length > 0 && (
        <div className="card p-6">
          <h2 className="t-body-lg">Mode revisions</h2>
          <table className="tbl mt-3">
            <thead><tr><th>Mode / engine</th><th>Reason</th><th>When</th></tr></thead>
            <tbody>
              {data.revisions.map((r: any) => (
                <tr key={r.id}>
                  <td className="mono text-white">{r.mode_id}</td>
                  <td className="text-ink-subdued">{r.reason}</td>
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

/* ── Guardrails (cost + quality gates) ───────────────────────────────── */

function Guardrails({ channelId }: { channelId: string }) {
  const { data } = useApi<any>(`/api/channels/${channelId}/guardrails`);
  const spend = data?.spend || [];
  const journal = data?.journal || [];
  const totalSpend = spend.reduce((a: number, s: any) => a + Number(s.spent || 0), 0);
  const cap = data?.monthlyBudgetCap;

  return (
    <div className="flex flex-col gap-6">
      <div className="card p-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h2 className="t-heading-md">Cost guardrails</h2>
          <span className={`chip ${data?.costMode === "$0" ? "chip-lime" : "chip-ok"}`}>
            {data?.costMode === "$0" ? "$0 mode — paid calls refused" : "standard"}
          </span>
        </div>
        <div className="grid sm:grid-cols-3 gap-4 mt-5">
          <Stat label="Spend · 30d" value={`$${totalSpend.toFixed(2)}`} />
          <Stat label="Monthly cap" value={cap ? `$${cap}` : "none"} />
          <Stat label="Per-video cap" value={data?.perVideoCap ? `$${data.perVideoCap}` : "none"} />
        </div>
        {cap && (
          <div className="mt-5">
            <div className="flex justify-between t-caption">
              <span>budget use</span>
              <span className="mono">${totalSpend.toFixed(2)} / ${cap}</span>
            </div>
            <div className="h-2 mt-2 rounded-full bg-hairline overflow-hidden">
              <div className={`h-full rounded-full ${totalSpend / cap > 0.8 ? "bg-error" : totalSpend / cap > 0.5 ? "bg-warn" : "bg-primary"}`}
                style={{ width: `${Math.min(100, (totalSpend / cap) * 100)}%` }} />
            </div>
          </div>
        )}
        {spend.length > 0 && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
            {spend.map((s: any) => (
              <div key={s.capability} className="tile p-4">
                <div className="t-caption capitalize">{s.capability}</div>
                <div className="mono text-white mt-1">${Number(s.spent).toFixed(2)}</div>
                <div className="t-caption">{s.calls} calls</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card p-6">
        <h2 className="t-heading-md">Quality & review gates</h2>
        <p className="t-caption mt-1">Autonomy never skips these — even in full-auto.</p>
        <div className="grid sm:grid-cols-2 gap-3 mt-4">
          {[
            ["approvalRequired", "Human approval before publish"],
            ["factReview", "Fact review (claims → sources)"],
            ["mediaRights", "Media rights confirmation"],
            ["aiDisclosure", `AI disclosure: ${data?.gates?.aiDisclosure || "auto"}`]
          ].map(([key, label]) => (
            <div key={key} className="tile p-4 flex items-center gap-3">
              {/* audit WE-06: the dot is not the only signal — the gate's
                  state is written out as well. */}
              <span role="img" aria-label={data?.gates?.[key] ? "enabled" : "disabled"} className={`w-2 h-2 rounded-full ${data?.gates?.[key] ? "bg-ok" : "bg-hairline-warm"}`} />
              <span className="t-body-md text-on-canvas-subdued">{label}</span>
              <span className="sr-only">{data?.gates?.[key] ? "— enabled" : "— disabled"}</span>
            </div>
          ))}
        </div>
        <div className="tile p-4 mt-4 flex items-center gap-3">
          <span role="img" aria-label={data?.dryRun ? "dry-run on" : "dry-run off"} className={`w-2 h-2 rounded-full ${data?.dryRun ? "bg-warn" : "bg-hairline-warm"}`} />
          <span className="t-body-md text-on-canvas-subdued">Dry-run publishing {data?.dryRun ? "ON — no real uploads" : "off"}</span>
        </div>
      </div>

      <div className="card p-6">
        <h2 className="t-body-lg">Cost journal</h2>
        {journal.length === 0 ? (
          <p className="t-caption mt-2">No recorded calls yet. Every provider call lands here with its cost.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl mt-3">
              <thead><tr><th>Capability</th><th>Provider</th><th>Units</th><th>Cost</th><th>Note</th></tr></thead>
              <tbody>
                {journal.map((j: any) => (
                  <tr key={j.created_at + j.capability}>
                    <td className="capitalize">{j.capability}</td>
                    <td className="text-white">{j.label || "—"}</td>
                    <td className="mono">{fmt(Number(j.units))}</td>
                    <td className="mono text-primary">${Number(j.amount).toFixed(4)}</td>
                    <td className="t-caption">{j.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="tile p-4">
      <div className="t-caption">{label}</div>
      <div className="t-body-lg text-white mt-1">{value}</div>
    </div>
  );
}

/* ── Platforms ───────────────────────────────────────────────────────── */

function Platforms({ channelId }: { channelId: string }) {
  const { data: platforms, refresh } = useApi<any>(`/api/channels/${channelId}/platforms`);
  const [oauth, setOauth] = useState({ clientId: "", clientSecret: "" });
  const [oauthUrl, setOauthUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

      <details className="tile p-4 mt-5">
        <summary className="t-body-md text-white cursor-pointer">Connect YouTube (your own Google Cloud OAuth client)</summary>
        <div className="flex flex-col gap-3 mt-4 max-w-md">
          <input className="field" placeholder="Google OAuth client id" value={oauth.clientId} onChange={e => setOauth({ ...oauth, clientId: e.target.value })} />
          <input className="field" type="password" placeholder="client secret" value={oauth.clientSecret} onChange={e => setOauth({ ...oauth, clientSecret: e.target.value })} />
          <button className="btn-secondary" onClick={connectYouTube}>Generate consent URL</button>
          {oauthUrl && (
            <a className="a-lime break-all text-[12px]" href={oauthUrl} target="_blank" rel="noreferrer">Open Google consent →</a>
          )}
          {error && <span role="alert" className="t-caption text-error">{error}</span>}
          <p className="t-caption">
            Create a Desktop-app OAuth client in Google Cloud Console with the YouTube Data API enabled,
            add your Google account as a test user, then complete the consent flow.
          </p>
          <button className="btn-ghost w-fit" onClick={() => refresh()}>↻ Refresh connected accounts</button>
        </div>
      </details>
    </div>
  );
}

/* ── Feature flags ──────────────────────────────────────────────────── */

function Flags({ channelId }: { channelId: string }) {
  const { data: flagsData, refresh: refreshFlags } = useApi<any>(`/api/channels/${channelId}/flags`);
  const [newFlag, setNewFlag] = useState({ flag: "", enabled: true });
  const [error, setError] = useState<string | null>(null);

  async function putFlag() {
    setError(null);
    try {
      await api(`/api/channels/${channelId}/flags`, { method: "PUT", body: JSON.stringify(newFlag) });
      setNewFlag({ flag: "", enabled: true });
      refreshFlags();
    } catch (e: any) { setError(e.message); }
  }

  // failed flag mutations used to reject with no handler: an unhandled
  // promise in the console while the toggle looked like it had worked
  async function toggleFlag(f: any) {
    setError(null);
    try {
      await api(`/api/channels/${channelId}/flags`, { method: "PUT", body: JSON.stringify({ flag: f.flag, enabled: !f.enabled }) });
      refreshFlags();
    } catch (e: any) { setError(e.message); }
  }

  async function deleteFlag(f: any) {
    setError(null);
    try {
      await api(`/api/channels/${channelId}/flags/${encodeURIComponent(f.flag)}`, { method: "DELETE" });
      refreshFlags();
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div className="card p-6">
      <h2 className="t-heading-md">Feature flags</h2>
      <p className="t-caption mt-1">Roll new engines and experiments out to this channel only, before anyone else sees them.</p>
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
      {error && <p role="alert" className="t-caption text-error mt-3">{error}</p>}
    </div>
  );
}

/* ── Clone (export / import) ─────────────────────────────────────────── */

function Clone({ channelId, channel }: { channelId: string; channel: any }) {
  const [importState, setImportState] = useState<{ busy: boolean; result: string | null; error: string | null }>({ busy: false, result: null, error: null });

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

  return (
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
        {importState.result && <span className="t-caption text-ok">{importState.result}</span>}
        {importState.error && <span role="alert" className="t-caption text-error">{importState.error}</span>}
      </div>
    </div>
  );
}

/* ── Formats: enable short/long, params, shorts strategy ─────────────── */

function Formats({ channelId }: { channelId: string }) {
  const PLATFORMS: Array<[string, string]> = [
    ["youtube", "YouTube"],
    ["tiktok", "TikTok"],
    ["x", "X (Twitter)"],
    ["instagram", "Instagram Reels"]
  ];
  const { data, refresh } = useApi<any>(`/api/channels/${channelId}/formats`);
  const rows = (data?.formats || []);
  const [draft, setDraft] = useState<any[] | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [windowDraft, setWindowDraft] = useState<Record<string, string>>({});

  useEffect(() => { setDraft(null); }, [data]);

  const working = draft ?? rows.map((r: any) => ({
    format: r.format,
    max_duration_seconds: r.max_duration_seconds,
    aspect_ratio: r.aspect_ratio,
    videos_per_week: r.videos_per_week,
    publish_windows: r.publish_windows || [],
    shorts_hook: Boolean(r.shorts_hook),
    // The publish platforms for a format are stored in their own table.
    // The screen used to send an empty list, so the platforms chosen in the
    // creation wizard were invisible here and could not be changed.
    targets: r.targets || [],
    enabled: r.enabled !== false
  }));

  function update(format: string, patch: any) {
    setDraft(working.map((f: any) => f.format === format ? { ...f, ...patch } : f));
  }

  function toggleTarget(format: string, platform: string) {
    const row = working.find((f: any) => f.format === format);
    if (!row) return;
    const targets: string[] = row.targets || [];
    update(format, {
      targets: targets.includes(platform)
        ? targets.filter((t: string) => t !== platform)
        : [...targets, platform]
    });
  }

  // Publish windows are the times a format goes out. The scheduler and the
  // calendar both read them, but no screen ever let an operator set one:
  // the wizard hardcoded a default and the settings screen did not show
  // them at all, so the setting was only reachable through the API.
  function addWindow(format: string) {
    const value = (windowDraft[format] || "").trim();
    if (!/^\d{2}:\d{2}$/.test(value)) return;
    const row = working.find((f: any) => f.format === format);
    const windows: string[] = row?.publish_windows || [];
    if (windows.includes(value)) return;
    update(format, { publish_windows: [...windows, value].sort() });
    setWindowDraft(d => ({ ...d, [format]: "" }));
  }

  function removeWindow(format: string, value: string) {
    const row = working.find((f: any) => f.format === format);
    const windows: string[] = row?.publish_windows || [];
    update(format, { publish_windows: windows.filter((w: string) => w !== value) });
  }

  function toggle(format: string) {
    const row = working.find((f: any) => f.format === format);
    if (row) {
      update(format, { enabled: !row.enabled });
    } else {
      // enable a new format with mode defaults: long = 16:9 @ 900s, short = 9:16 @ 60s
      const isLong = format === "long";
      setDraft([...working, {
        format,
        max_duration_seconds: isLong ? 900 : 60,
        aspect_ratio: isLong ? "16:9" : "9:16",
        videos_per_week: isLong ? 3 : 5,
        publish_windows: isLong ? ["10:00"] : ["09:00", "18:00"],
        shorts_hook: isLong,
        targets: [],
        enabled: true
      }]);
    }
  }

  async function save() {
    setSaved(null); setError(null);
    try {
      await api(`/api/channels/${channelId}/formats`, { method: "PUT", body: JSON.stringify({ formats: working }) });
      setSaved("Formats saved.");
      setDraft(null);
      refresh();
    } catch (e: any) { setError(e.message); }
  }

  const modeFormats = ["short", "long"];

  return (
    <div className="card p-6">
      <h2 className="t-heading-md">Formats</h2>
      <p className="t-caption mt-1">
        A channel only renders the formats enabled here. Long form defaults to 16:9 at 900s; shorts to 9:16 at 60s.
        Hook shorts: every long video also generates a companion short that leaves the viewer in suspense to click over.
      </p>
      <div className="flex flex-col gap-4 mt-5">
        {modeFormats.map(f => {
          const row = working.find((r: any) => r.format === f);
          const isLong = f === "long";
          const active = Boolean(row && row.enabled !== false);
          return (
            <div key={f} className={`tile p-5 transition ${active ? "border-ok" : "opacity-70"}`}>
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={active} onChange={() => toggle(f)} />
                <span className="t-body-lg text-white capitalize">{isLong ? "long form" : "short form"}</span>
                {!active && <span className="chip">off — enable to render</span>}
              </label>
              {active && row && (
                <div className="grid sm:grid-cols-3 gap-4 mt-4">
                  <label className="flex flex-col gap-1.5">
                    <span className="t-caption">Max duration (s)</span>
                    <input className="field" type="number" value={row.max_duration_seconds}
                      onChange={e => update(f, { max_duration_seconds: Number(e.target.value) })} />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="t-caption">Aspect</span>
                    <select className="field" value={row.aspect_ratio} onChange={e => update(f, { aspect_ratio: e.target.value })}>
                      {["9:16", "16:9", "1:1"].map(a => <option key={a}>{a}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="t-caption">Videos / week</span>
                    <input className="field" type="number" value={row.videos_per_week}
                      onChange={e => update(f, { videos_per_week: Number(e.target.value) })} />
                  </label>
                </div>
              )}
              {active && row && isLong && (
                <div className="tile p-4 mt-4">
                  <span className="t-caption block mb-2">Shorts strategy</span>
                  <div className="flex flex-col gap-2">
                    <label className="flex items-start gap-3 p-2 rounded-lg cursor-pointer">
                      <input type="radio" name="fmt_hook" checked={Boolean(row.shorts_hook)} onChange={() => update(f, { shorts_hook: true })} />
                      <span className="t-caption">Hook shorts — every long video also generates a suspense-summary short that drives viewers to the long video.</span>
                    </label>
                    <label className="flex items-start gap-3 p-2 rounded-lg cursor-pointer">
                      <input type="radio" name="fmt_hook" checked={!row.shorts_hook} onChange={() => update(f, { shorts_hook: false })} />
                      <span className="t-caption">Standalone — no hook shorts derived; every short is fully independent.</span>
                    </label>
                  </div>
                </div>
              )}
              {active && row && (
                <div className="tile p-4 mt-4">
                  <span className="t-caption block mb-2">Publish platforms</span>
                  <p className="t-caption mb-3">
                    Every production in this format is queued to the platforms ticked here.
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {PLATFORMS.map(([id, label]) => (
                      <label key={id} className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={(row.targets || []).includes(id)}
                          onChange={() => toggleTarget(f, id)}
                        />
                        <span className="t-body-md text-white">{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {active && row && (
                <div className="tile p-4 mt-4">
                  <span className="t-caption block mb-2">Publish windows</span>
                  <p className="t-caption mb-3">
                    The times this format goes out (24-hour clock). The scheduler queues against
                    these, and the calendar shows them.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    {(row.publish_windows || []).length === 0 && (
                      <span className="t-caption">none — the default window is used</span>
                    )}
                    {(row.publish_windows || []).map((w: string) => (
                      <span key={w} className="chip">
                        {w}
                        <button
                          type="button"
                          aria-label={`Remove publish window ${w}`}
                          onClick={() => removeWindow(f, w)}
                          className="ml-2 text-ink-subdued hover:text-white"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      className="field"
                      type="time"
                      value={windowDraft[f] || ""}
                      aria-label={`Publish window for ${f}`}
                      onChange={e => setWindowDraft(d => ({ ...d, [f]: e.target.value }))}
                    />
                    <button type="button" className="btn-secondary" onClick={() => addWindow(f)}>
                      Add window
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 mt-5">
        <button className="btn-primary" onClick={save}>Save formats</button>
        {saved && <span className="t-caption text-ok">{saved}</span>}
        {error && <span role="alert" className="t-caption text-error">{error}</span>}
      </div>
    </div>
  );
}
