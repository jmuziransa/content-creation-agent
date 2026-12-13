"use client";

import { use } from "react";
import { useEffect, useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { api, useApi, fmt } from "@/lib/api";

// Channel settings — everything configurable for one channel, split into
// categories (was: Basics page + Mode page + Guardrails page).
//
// Feature flags were removed from this page (11 Dec 2026 round): nothing in
// the runner, the clip pipeline or this web app reads channel_feature_flags,
// so the panel could turn nothing on or off — a control that lies. The API
// routes stay for scripts and future features.

const SECTIONS = ["basics", "mode", "formats", "guardrails", "platforms", "clone"] as const;
type Section = typeof SECTIONS[number];
const SECTION_LABELS: Record<Section, string> = {
  basics: "Basics",
  mode: "Mode & Engine",
  formats: "Formats",
  guardrails: "Guardrails",
  platforms: "Platforms",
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
  // Language, timezone, CTA and banned topics are all read by the pipeline
  // (script prompt vars, publish-window resolution) but were never on this
  // form — the settings existed only through the API. brand carries
  // voice/cta/bannedTopics/vibe; gates live in Guardrails.
  const [patch, setPatch] = useState({
    name: channel.name,
    description: channel.description || "",
    language: channel.language || "en",
    timezone: channel.timezone || "UTC"
  });
  const [status, setStatus] = useState(channel.status);
  const [cta, setCta] = useState(channel.brand?.cta || "");
  const [banned, setBanned] = useState(String(channel.brand?.bannedTopics || ""));
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaved(null);
    setError(null);
    try {
      await api(`/api/channels/${channelId}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...patch, status,
          brand: {
            ...(channel.brand || {}),
            cta: cta.trim() || null,
            bannedTopics: banned.split(",").map(s => s.trim()).filter(Boolean).join(",") || null
          }
        })
      });
      setSaved("Saved.");
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div className="flex flex-col gap-6">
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
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="t-caption">Language (drives the script writer)</span>
              <select className="field" value={patch.language} onChange={e => setPatch({ ...patch, language: e.target.value })}>
                {[["en", "English"], ["de", "German"], ["es", "Spanish"], ["fr", "French"], ["pt-BR", "Portuguese (BR)"], ["hi", "Hindi"], ["ja", "Japanese"]].map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="t-caption">Timezone (publish windows run on it)</span>
              <select className="field" value={patch.timezone} onChange={e => setPatch({ ...patch, timezone: e.target.value })}>
                {["UTC", "Europe/Berlin", "Europe/London", "America/New_York", "America/Chicago", "America/Los_Angeles", "Asia/Tokyo", "Asia/Kolkata", "Australia/Sydney"].map(tz => (
                  <option key={tz}>{tz}</option>
                ))}
              </select>
            </label>
          </div>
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

      <div className="card p-6">
        <h2 className="t-heading-md">Brand &amp; rules</h2>
        <p className="t-caption mt-1">
          Both fields feed the script writer directly: the CTA lands at the end of every script,
          and a banned topic is refused before any paid call and re-checked at QA.
        </p>
        <div className="flex flex-col gap-4 mt-5">
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Call to action (appended to every script)</span>
            <input className="field" placeholder="e.g. Subscribe for a new deep dive every Tuesday" value={cta} onChange={e => setCta(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Banned topics (comma-separated — refused before generation)</span>
            <input className="field" placeholder="e.g. politics, crypto, tragedy" value={banned} onChange={e => setBanned(e.target.value)} />
          </label>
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
  const [variantSaved, setVariantSaved] = useState<string | null>(null);
  const [variantError, setVariantError] = useState<string | null>(null);

  async function saveVariant(v: string) {
    setVariantSaved(null);
    setVariantError(null);
    try {
      await api(`/api/channels/${channelId}`, {
        method: "PATCH",
        body: JSON.stringify({ settings: { stickman_variant: v } })
      });
      setVariantSaved("Saved — new videos use this unless a render overrides it.");
      refresh();
    } catch (e: any) {
      setVariantError(e.message);
    }
  }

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

        {/* Stickman render style — the wizard's one-time 2D/3D pick, finally
            visible and changeable here (settings audit: "chosen in the wizard
            and never shown again"). The engine reads channel.settings.
            stickman_variant as the channel default; a per-video override still
            wins. */}
        {current?.mode?.id === "stickman" && (
          <div className="tile p-5 mt-5">
            <span className="t-body-md text-white block">Render style (channel default)</span>
            <span className="t-caption block mt-1 mb-3">
              One mode, two looks: flat 2D cast, or the same cast inside 3D sets. Individual videos can still override this.
            </span>
            <div className="flex items-center gap-2">
              {["2d", "3d"].map(v => (
                <button
                  key={v}
                  className={`chip cursor-pointer ${(data?.settings?.stickman_variant || "2d") === v ? "chip-lime" : ""}`}
                  onClick={() => saveVariant(v)}
                >
                  {v.toUpperCase()} {v === "2d" ? "(always free)" : "(Blender or depth fallback)"}
                </button>
              ))}
              {variantSaved && <span className="t-caption text-ok">{variantSaved}</span>}
              {variantError && <span role="alert" className="t-caption text-error">{variantError}</span>}
            </div>
          </div>
        )}

        {/* A clips-mode channel's engine is the import flow itself — the
            honest "what now" is the Clip Studio page, not a generation
            button that its own API refuses. */}
        {current?.mode?.id === "clips" && (
          <div className="tile p-5 mt-5 border-ok">
            <span className="t-body-md text-white block">This channel makes videos by importing them</span>
            <span className="t-caption block mt-1">
              There is nothing to generate here: paste a YouTube link or upload a file on the Clip Studio page —
              each cut becomes a production on this channel&apos;s pipeline, with QA, review and the publish
              windows from its short format. Text and voice providers are optional (title polish only).
            </span>
          </div>
        )}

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
  const { data, refresh } = useApi<any>(`/api/channels/${channelId}/guardrails`);
  const spend = data?.spend || [];
  const journal = data?.journal || [];
  const totalSpend = spend.reduce((a: number, s: any) => a + Number(s.spent || 0), 0);
  const cap = data?.monthlyBudgetCap;

  // The panel used to be a read-only mirror: every value it showed was
  // enforced by the pipeline (caps before every paid call, $0 mode in the
  // provider registry, dry-run in the publish adapter, gates at QA and
  // approval) but NONE of them could be changed here — the honest controls
  // lived only in the API. Editing goes through PATCH /api/channels/:id,
  // which validates each field, and the stats stay read-only truth.
  const [draft, setDraft] = useState<any | null>(null);
  useEffect(() => { setDraft(null); }, [data]);
  const working = draft ?? {
    monthlyBudgetCap: data?.monthlyBudgetCap ?? "",
    perVideoCap: data?.perVideoCap ?? "",
    costMode: data?.costMode || "standard",
    dryRun: Boolean(data?.dryRun),
    gates: {
      approvalRequired: data?.gates?.approvalRequired !== false,
      factReview: Boolean(data?.gates?.factReview),
      mediaRights: Boolean(data?.gates?.mediaRights),
      aiDisclosure: data?.gates?.aiDisclosure || "auto"
    }
  };
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setSaved(null);
    setError(null);
    try {
      await api(`/api/channels/${channelId}`, {
        method: "PATCH",
        body: JSON.stringify({
          monthly_budget_cap: working.monthlyBudgetCap === "" ? null : Number(working.monthlyBudgetCap),
          per_video_cap: working.perVideoCap === "" ? null : Number(working.perVideoCap),
          cost_mode: working.costMode,
          dry_run: Boolean(working.dryRun),
          gates: {
            approvalRequired: Boolean(working.gates.approvalRequired),
            factReview: Boolean(working.gates.factReview),
            mediaRights: Boolean(working.gates.mediaRights),
            aiDisclosure: working.gates.aiDisclosure
          }
        })
      });
      setDraft(null);
      setSaved("Saved.");
      refresh();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  }

  const set = (patch: any) => setDraft({ ...working, ...patch });
  const setGate = (k: string, v: any) => set({ gates: { ...working.gates, [k]: v } });

  return (
    <div className="flex flex-col gap-6">
      <div className="card p-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h2 className="t-heading-md">Cost guardrails</h2>
          <select
            className="field w-44"
            aria-label="Cost mode"
            value={working.costMode}
            onChange={e => set({ costMode: e.target.value })}
          >
            <option value="standard">standard — paid providers allowed</option>
            <option value="$0">$0 mode — paid calls refused</option>
          </select>
        </div>
        <div className="grid sm:grid-cols-3 gap-4 mt-5">
          <Stat label="Spend · 30d (read-only)" value={`$${totalSpend.toFixed(2)}`} />
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Monthly cap (USD, blank = none)</span>
            <input className="field" type="number" min="0" step="0.01" placeholder="none"
              value={working.monthlyBudgetCap}
              onChange={e => set({ monthlyBudgetCap: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Per-video cap (USD, blank = none)</span>
            <input className="field" type="number" min="0" step="0.01" placeholder="none"
              value={working.perVideoCap}
              onChange={e => set({ perVideoCap: e.target.value })} />
          </label>
        </div>
        <p className="t-caption mt-3">
          Caps are checked BEFORE every paid provider call — a cap that only shows in the journal is a receipt, not a limit.
        </p>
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
        <h2 className="t-heading-md">Quality &amp; review gates</h2>
        <p className="t-caption mt-1">
          These are enforced — never skipped, even in full-auto. Turning a gate off removes that check for this channel only.
        </p>
        <div className="grid sm:grid-cols-2 gap-3 mt-4">
          {([
            ["approvalRequired", "Human approval before publish", "ON: every production waits for your review. OFF: QA-passed videos are auto-approved and queued to the channel's publish windows."],
            ["factReview", "Fact review (claims → sources)", "Marks the production's claims as human-verified when you approve it."],
            ["mediaRights", "Media rights confirmation", "QA fails when a scene's visual has no license/source record."]
          ] as const).map(([key, label, hint]) => (
            <label key={key} className="tile p-4 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={Boolean(working.gates[key])}
                onChange={e => setGate(key, e.target.checked)}
              />
              <span>
                <span className="t-body-md text-on-canvas-subdued block">{label}</span>
                <span className="t-caption mt-1 block">{hint}</span>
              </span>
            </label>
          ))}
          <label className="tile p-4 flex flex-col gap-2">
            <span className="t-body-md text-on-canvas-subdued">AI disclosure</span>
            <select className="field" value={working.gates.aiDisclosure} onChange={e => setGate("aiDisclosure", e.target.value)}>
              <option value="auto">auto — labelled by the mode manifest</option>
              <option value="always">always — disclose on every video</option>
              <option value="never">never</option>
            </select>
          </label>
        </div>
        <label className="tile p-4 mt-4 flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            className="mt-1"
            checked={Boolean(working.dryRun)}
            onChange={e => set({ dryRun: e.target.checked })}
          />
          <span>
            <span className="t-body-md text-on-canvas-subdued block">Dry-run publishing</span>
            <span className="t-caption mt-1 block">
              ON: publish targets are planned and rehearsed but nothing is uploaded to the platforms.
            </span>
          </span>
        </label>
        <div className="flex items-center gap-4 mt-5">
          <button className="btn-primary" disabled={saving} onClick={save}>
            {saving ? "Saving…" : "Save guardrails"}
          </button>
          {saved && <span className="t-caption text-ok">{saved}</span>}
          {error && <span role="alert" className="t-caption text-error">{error}</span>}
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
        <p className="t-caption mt-3">No accounts connected. Approvals on YouTube-targeting formats are skipped with the honest reason "no connected account" — connect one below to publish.</p>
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
        Export the whole setup (mode lock, formats, targets, settings, provider bindings) as a JSON bundle — secrets are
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
  // Mode honesty (11 Dec 2026 round): the channel's mode manifest decides
  // which formats, aspects and duration bounds exist at all. The old form
  // hardcoded short+long, 9:16/16:9/1:1 and free-form durations, so a
  // kinetic (short-only) channel could "save" a long format that the API
  // silently dropped, and every mode was offered aspects it cannot render.
  const { data, refresh } = useApi<any>(`/api/channels/${channelId}/formats`);
  const rows = (data?.formats || []);
  const mode = data?.mode || null;
  const platforms: Array<any> = data?.platforms || [];
  const timezone = data?.timezone || "UTC";
  const modeFormats: string[] = mode?.formats || ["short", "long"];
  const boundsFor = (f: string) => (mode?.duration?.[f] || null);

  const [draft, setDraft] = useState<any[] | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [windowDraft, setWindowDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => { setDraft(null); }, [data]);

  const working = draft ?? rows.map((r: any) => ({
    format: r.format,
    max_duration_seconds: r.max_duration_seconds,
    aspect_ratio: r.aspect_ratio,
    videos_per_week: r.videos_per_week,
    publish_windows: r.publish_windows || [],
    shorts_hook: Boolean(r.shorts_hook),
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

  function addWindow(format: string) {
    const value = (windowDraft[format] || "").trim();
    if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(value)) return;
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
      // enable with the mode's own defaults, clamped to the mode bounds
      const isLong = format === "long";
      const b = boundsFor(format);
      const dur = isLong ? 900 : 60;
      setDraft([...working, {
        format,
        max_duration_seconds: b ? Math.min(dur, b[1]) : dur,
        aspect_ratio: (mode?.aspectRatios || [isLong ? "16:9" : "9:16"])[0],
        videos_per_week: isLong ? 3 : 5,
        publish_windows: isLong ? ["10:00"] : ["09:00", "18:00"],
        shorts_hook: isLong,
        targets: [],
        enabled: true
      }]);
    }
  }

  async function save() {
    setSaving(true);
    setSaved(null); setError(null);
    try {
      await api(`/api/channels/${channelId}/formats`, { method: "PUT", body: JSON.stringify({ formats: working }) });
      setSaved("Formats saved.");
      setDraft(null);
      refresh();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  }

  return (
    <div className="card p-6">
      <h2 className="t-heading-md">Formats</h2>
      <p className="t-caption mt-1">
        A channel only renders the formats its mode supports{mode ? ` (${mode.id.replace(/_/g, " ")}: ${modeFormats.join(", ")})` : ""}.
        Long form defaults to 16:9; shorts to 9:16. Publish windows run on the channel&apos;s timezone ({timezone}).
      </p>
      <div className="flex flex-col gap-4 mt-5">
        {modeFormats.map(f => {
          const row = working.find((r: any) => r.format === f);
          const isLong = f === "long";
          const active = Boolean(row && row.enabled !== false);
          const b = boundsFor(f);
          return (
            <div key={f} className={`tile p-5 transition ${active ? "border-ok" : "opacity-70"}`}>
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={active} onChange={() => toggle(f)} />
                <span className="t-body-lg text-white capitalize">{isLong ? "long form" : "short form"}</span>
                {!active && <span className="chip">off — enable to render</span>}
                {b && <span className="chip">{b[0]}–{b[1]}s allowed by the mode</span>}
              </label>
              {active && row && (
                <div className="grid sm:grid-cols-3 gap-4 mt-4">
                  <label className="flex flex-col gap-1.5">
                    <span className="t-caption">Max duration (s){b ? ` — ${b[0]} to ${b[1]}` : ""}</span>
                    <input className="field" type="number"
                      min={b ? b[0] : undefined} max={b ? b[1] : undefined}
                      value={row.max_duration_seconds}
                      onChange={e => update(f, { max_duration_seconds: Number(e.target.value) })} />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="t-caption">Aspect (mode allows {(mode?.aspectRatios || []).join(", ")})</span>
                    <select className="field" value={row.aspect_ratio} onChange={e => update(f, { aspect_ratio: e.target.value })}>
                      {(mode?.aspectRatios || ["9:16", "16:9", "1:1"]).map((a: string) => <option key={a}>{a}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="t-caption">Videos / week</span>
                    <input className="field" type="number" min="1" max="21" value={row.videos_per_week}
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
                    Targets are created for the platforms ticked here when a video is approved.
                    Platforms marked <span className="text-warn">not live</span> have no working upload
                    adapter yet — ticking them is stored for later, but approvals skip them with an honest reason
                    (a dry-run channel may still rehearse them).
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {platforms.map((pf: any) => {
                      const on = (row.targets || []).includes(pf.id);
                      return (
                        <label key={pf.id} className={`flex items-start gap-3 cursor-pointer ${pf.live ? "" : "opacity-80"}`}>
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={on}
                            onChange={() => toggleTarget(f, pf.id)}
                          />
                          <span>
                            <span className="t-body-md text-white">{pf.label} {!pf.live && <span className="chip chip-warn">not live</span>}</span>
                            {!pf.live && pf.note && <span className="t-caption block mt-0.5">{pf.note}</span>}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              {active && row && (
                <div className="tile p-4 mt-4">
                  <span className="t-caption block mb-2">Publish windows</span>
                  <p className="t-caption mb-3">
                    The times this format goes out, in the channel&apos;s timezone ({timezone}). The scheduler queues
                    against these, and the calendar shows them.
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
        <button className="btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save formats"}</button>
        {saved && <span className="t-caption text-ok">{saved}</span>}
        {error && <span role="alert" className="t-caption text-error">{error}</span>}
      </div>
    </div>
  );
}

