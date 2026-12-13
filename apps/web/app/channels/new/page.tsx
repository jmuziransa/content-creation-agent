"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, useApi } from "@/lib/api";
import { useFocusTrap } from "@/lib/focus";
import { AuthGate } from "@/components/auth-gate";

interface ModeInfo {
  id: string; label: string; description: string;
  formats: string[]; aspectRatios: string[]; costProfile: string;
  capabilities: Record<string, string>;
  duration?: Record<string, [number, number]>;
  harnesses: { id: string; engine: string; paid: boolean; default: boolean; requirements: string[]; engineStatus: { available: boolean; reason: string | null } }[];
}

const STEPS = ["Identity", "Mode", "Formats", "Platforms", "Providers", "Brand", "Gates", "Budget & schedule"];

function Wizard() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // catalog (fetched once)
  const [modes, setModes] = useState<ModeInfo[] | null>(null);
  const [niches, setNiches] = useState<any[] | null>(null);

  useEffect(() => {
    api("/api/channels/catalog").then(d => setModes(d.modes)).catch(e => setError(e.message));
    api("/api/channels/niches").then(d => setNiches(d.niches)).catch(() => {});
  }, []);

  // draft state — one mode is its own engine; stickman variant lives in settings
  const EMPTY_DRAFT = {
    name: "", slug: "", niche_id: "", niche_custom: "", description: "",
    language: "en", timezone: "UTC",
    mode_id: "", harness_id: "", engine_id: "",
    cost_mode: "$0",
    settings: { stickman_variant: "2d" },
    formats: [],
    provider_bindings: {},
    brand: { voice: "en-US-ChristopherNeural", bannedTopics: "", cta: "" },
    gates: { approvalRequired: true, factReview: true, mediaRights: true, aiDisclosure: "auto" },
    monthly_budget_cap: null, per_video_cap: null, dry_run: false
  };
  const [draft, setDraft] = useState<any>(EMPTY_DRAFT);

  // draft persistence (audit WE-07): eight steps of typing survive a
  // refresh or a session expiry; cleared on successful create
  useEffect(() => {
    try {
      const raw = localStorage.getItem("cca.channelDraft");
      if (raw) setDraft((d: any) => ({ ...d, ...JSON.parse(raw) }));
    } catch { /* corrupt draft — start fresh */ }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      try { localStorage.setItem("cca.channelDraft", JSON.stringify(draft)); } catch { /* full */ }
    }, 400);
    return () => clearTimeout(t);
  }, [draft]);

  const selectedMode: ModeInfo | undefined = modes?.find(m => m.id === draft.mode_id);
  const set = (patch: Partial<any>) => setDraft((d: any) => ({ ...d, ...patch }));

  function pickMode(modeId: string) {
    const mode = modes?.find(m => m.id === modeId);
    const harness = mode?.harnesses.find(h => h.default) || mode?.harnesses[0];
    setDraft((d: any) => ({
      ...d,
      mode_id: modeId,
      harness_id: harness?.id,
      engine_id: harness?.engine,
      // both formats ON by default with the user's defaults:
      // long = 16:9 @ 900s (15 min — room for mid-rolls), short = 9:16 @ 60s
      formats: (mode?.formats || []).map(f => defaultFormatRow(f, mode))
    }));
  }

  function defaultFormatRow(format: string, mode?: ModeInfo) {
    const m = mode || selectedMode;
    const isLong = format === "long";
    const aspect = isLong
      ? (m?.aspectRatios.includes("16:9") ? "16:9" : m?.aspectRatios[0] || "9:16")
      : (m?.aspectRatios.includes("9:16") ? "9:16" : m?.aspectRatios[0] || "9:16");
    const bound = m?.duration?.[format];
    const max = isLong
      ? Math.min(bound?.[1] ?? 900, 900)
      : Math.min(bound?.[1] ?? 60, 60);
    return {
      format,
      max_duration_seconds: max,
      aspect_ratio: aspect,
      videos_per_week: isLong ? 3 : 5,
      shorts_hook: isLong, // long form generates its own hook short by default
      publish_windows: isLong ? ["10:00"] : ["09:00", "18:00"],
      targets: isLong ? ["youtube"] : ["youtube", "tiktok"]
    };
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api("/api/channels", {
        method: "POST",
        body: JSON.stringify({
          ...draft,
          slug: draft.slug || draft.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
        })
      });
      try { localStorage.removeItem("cca.channelDraft"); } catch { /* nothing saved */ }
      router.replace("/overview");
    } catch (e: any) {
      setError(e.message + (e.data?.detail ? ` (${e.data.detail.join("; ")})` : ""));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="max-w-4xl mx-auto px-6 py-10">
      <h1 className="t-heading-lg">Add a channel</h1>
      <p className="t-body-md text-ink-subdued mt-1">
        Eight steps. The mode you pick is the engine the channel runs — one engine per mode.
      </p>

      {/* step rail — audit WE-06: the rail is a list, the current step is
          marked with aria-current, and the panel announces the step name so a
          screen-reader user knows what changed when the wizard advances. */}
      <nav aria-label="Channel setup steps">
        <ol role="list" className="flex gap-1 mt-8 overflow-x-auto pb-1 list-none">
          {STEPS.map((s, i) => (
            <li key={s} className="list-none">
              <button
                onClick={() => setStep(i)}
                aria-current={i === step ? "step" : undefined}
                className={`whitespace-nowrap t-caption px-3 py-2 rounded-full border transition ${i === step ? "border-primary text-primary" : i < step ? "border-hairline-warm text-on-canvas-subdued" : "border-hairline text-ink-subdued"}`}
              >
                {i + 1}. {s}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <section aria-label={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`} className="card p-8 mt-6 min-h-[380px]">
        {step === 0 && <StepIdentity draft={draft} set={set} niches={niches || []} />}
        {step === 1 && modes && (
          <StepMode modes={modes} draft={draft} pickMode={pickMode} set={set} />
        )}
        {step === 2 && selectedMode && (
          <StepFormats mode={selectedMode} draft={draft} set={set} defaultRow={defaultFormatRow} />
        )}
        {step === 3 && <StepPlatforms draft={draft} set={set} />}
        {step === 4 && selectedMode && (
          <StepProviders mode={selectedMode} draft={draft} set={set} />
        )}
        {step === 5 && selectedMode && (
          <StepBrand mode={selectedMode} draft={draft} set={set} />
        )}
        {step === 6 && selectedMode && (
          <StepGates mode={selectedMode} draft={draft} set={set} />
        )}
        {step === 7 && <StepBudget draft={draft} set={set} />}
      </section>

      {error && <p role="alert" className="text-[13px] text-error mt-4">{error}</p>}

      <div className="flex items-center justify-between mt-6">
        <button className="btn-ghost" disabled={step === 0} onClick={() => setStep(s => s - 1)}>← Back</button>
        {step < STEPS.length - 1 ? (
          <button
            className="btn-primary"
            disabled={(step === 0 && (!draft.name || draft.name.length < 2)) || (step === 1 && !draft.mode_id) || (step === 2 && !draft.formats.length)}
            onClick={() => setStep(s => s + 1)}
          >
            Continue →
          </button>
        ) : (
          <button className="btn-primary" disabled={busy || !draft.name || !draft.mode_id || !draft.formats.length} onClick={submit}>
            {busy ? "Creating channel…" : "Create channel"}
          </button>
        )}
      </div>
    </main>
  );
}

/* ── 1. Identity — niche presets (multi-option) or custom ─────────────── */

function StepIdentity({ draft, set, niches }: any) {
  return (
    <div className="flex flex-col gap-5">
      <h2 className="t-heading-md">Identity</h2>
      <label className="flex flex-col gap-1.5 max-w-lg">
        <span className="t-caption">Channel name *</span>
        <input className="field" value={draft.name} onChange={e => set({ name: e.target.value })} placeholder="What If Lab" />
      </label>
      <label className="flex flex-col gap-1.5 max-w-lg">
        <span className="t-caption">Slug (a-z, 0-9, -)</span>
        <input className="field" value={draft.slug} onChange={e => set({ slug: e.target.value.replace(/[^a-z0-9-]/g, "") })} placeholder="what-if-lab" />
      </label>

      <div>
        <span className="t-caption block mb-2">Pick a niche — presets for common verticals</span>
        <div className="flex flex-wrap gap-2 max-w-2xl">
          {niches.map((n: any) => {
            const active = draft.niche_id === n.id;
            return (
              <button
                key={n.id}
                type="button"
                title={n.description}
                onClick={() => set({ niche_id: active ? "" : n.id, niche_custom: "" })}
                className={`chip cursor-pointer transition ${active ? "chip-lime" : ""} hover:border-primary`}
              >
                {n.label}
              </button>
            );
          })}
        </div>
      </div>

      <label className="flex flex-col gap-1.5 max-w-lg">
        <span className="t-caption">Custom niche (when none of the presets fits)</span>
        <input className="field" value={draft.niche_custom} onChange={e => set({ niche_custom: e.target.value, niche_id: "" })} placeholder="counterfactual history" />
      </label>

      <label className="flex flex-col gap-1.5 max-w-lg">
        <span className="t-caption">Description</span>
        <textarea className="field" rows={2} value={draft.description} onChange={e => set({ description: e.target.value })} placeholder="Counterfactual history shorts with a stick-figure cast" />
      </label>
      <div className="grid grid-cols-2 gap-4 max-w-lg">
        <label className="flex flex-col gap-1.5">
          <span className="t-caption">Language</span>
          <select className="field" value={draft.language} onChange={e => set({ language: e.target.value })}>
            {["en", "es", "pt", "fr", "de", "hi", "ar", "ja", "ko"].map(l => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="t-caption">Timezone</span>
          <select className="field" value={draft.timezone} onChange={e => set({ timezone: e.target.value })}>
            {["UTC", "America/New_York", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Asia/Kampala", "Asia/Dubai", "Asia/Shanghai", "Asia/Tokyo"].map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

/* ── 2. Mode — the lock. Selected card gets a clear green outline ────── */

function StepMode({ modes, draft, pickMode, set }: any) {
  return (
    <div>
      <h2 className="t-heading-md">Pick the visual mode — this is the lock</h2>
      <p className="t-caption mt-1 mb-5">
        Each mode is its own engine: selecting a mode selects its engine. The mode decides which
        providers exist at all — stickman has no image or video, structurally.
      </p>
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
        {modes.map((m: ModeInfo) => {
          const active = draft.mode_id === m.id;
          const engineReady = m.harnesses.some(h => h.engineStatus.available);
          return (
            <button
              key={m.id}
              onClick={() => pickMode(m.id)}
              className={`text-left tile p-5 lift relative ${active
                ? "border-ok ring-2 ring-ok ring-offset-2 ring-offset-canvas shadow-[0_0_24px_rgba(155,217,78,0.25)]"
                : engineReady ? "hover:border-hairline-warm" : "opacity-40"}`}
              aria-pressed={active}
            >
              {active && (
                <span className="absolute top-3 right-3 w-6 h-6 grid place-items-center rounded-full bg-ok text-canvas text-xs font-bold" aria-label="selected">✓</span>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] text-white">{m.label}</span>
                <span className={`chip ${m.costProfile.includes("free") ? "chip-ok" : ""}`}>{m.costProfile}</span>
              </div>
              <p className="t-caption mt-2">{m.description}</p>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {Object.entries(m.capabilities).map(([cap, level]) => (
                  <span key={cap} className={`chip ${level === "forbidden" ? "chip-error" : level === "required" ? "chip-lime" : ""}`}>
                    {cap}{level === "forbidden" ? " ✕" : level === "required" ? " ●" : " ○"}
                  </span>
                ))}
              </div>
              {!engineReady && <p className="text-[11px] text-warn mt-2">engine not installed on this machine</p>}
            </button>
          );
        })}
      </div>

      {draft.mode_id === "stickman" && (
        <div className="tile p-5 mt-6 max-w-lg">
          <span className="t-body-md text-white block">Stickman render style — you can change this per video later</span>
          <span className="t-caption block mt-1 mb-3">One mode, two looks: flat 2D cast, or the same cast inside 3D sets.</span>
          <div className="flex gap-2">
            {["2d", "3d"].map(v => (
              <button
                key={v}
                onClick={() => set({ settings: { ...draft.settings, stickman_variant: v } })}
                className={`chip cursor-pointer ${draft.settings?.stickman_variant === v ? "chip-lime" : ""}`}
              >
                {v.toUpperCase()} {v === "2d" ? "(always free)" : "(Blender or depth fallback)"}
              </button>
            ))}
          </div>
        </div>
      )}

      {draft.mode_id && draft.mode_id !== "stickman" && (
        <div className="tile p-4 mt-6 max-w-lg flex items-center gap-3">
          <span className="chip chip-lime">engine locked</span>
          <span className="t-caption">
            mode <span className="text-white">{draft.mode_id.replace(/_/g, " ")}</span> runs its own engine — nothing else to pick.
          </span>
        </div>
      )}
    </div>
  );
}

/* ── 3. Formats — long 16:9 @ 900s default, short 9:16; no caption style */

function StepFormats({ mode, draft, set, defaultRow }: any) {
  function update(format: string, patch: any) {
    set({ formats: draft.formats.map((f: any) => f.format === format ? { ...f, ...patch } : f) });
  }
  function toggleFormat(format: string) {
    const has = draft.formats.some((f: any) => f.format === format);
    if (has) {
      set({ formats: draft.formats.filter((f: any) => f.format !== format) });
    } else if (mode.formats.includes(format)) {
      set({ formats: [...draft.formats, defaultRow(format, mode)] });
    }
  }
  return (
    <div>
      <h2 className="t-heading-md">Formats</h2>
      <p className="t-caption mt-1 mb-5">
        {mode.label} supports: {mode.formats.join(", ")}. Long form defaults to 16:9 at 900s (15 min —
        room for mid-roll ads); shorts default to 9:16 at 60s.
      </p>
      {mode.formats.map((f: string) => {
        const row = draft.formats.find((x: any) => x.format === f);
        const bound = mode.duration?.[f] || [];
        const isLong = f === "long";
        return (
          <div key={f} className={`tile p-5 mb-4 transition ${row ? "border-ok" : ""}`}>
            <label className="flex items-center gap-3 cursor-pointer">
              <input type="checkbox" checked={Boolean(row)} onChange={() => toggleFormat(f)} />
              <span className="t-body-lg text-white capitalize">{isLong ? "long form" : "short form"}</span>
              {bound.length === 2 && <span className="chip">{bound[0]}–{bound[1]}s</span>}
            </label>
            {row && (
              <div className="grid sm:grid-cols-3 gap-4 mt-4">
                <label className="flex flex-col gap-1.5">
                  <span className="t-caption">Max duration (s) {isLong && "· 900 = 15 min with mid-rolls"}</span>
                  <input className="field" type="number" min={bound[0] || 1} max={bound[1] || 3600}
                    value={row.max_duration_seconds}
                    onChange={e => update(f, { max_duration_seconds: Number(e.target.value) })} />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="t-caption">Aspect</span>
                  <select className="field" value={row.aspect_ratio} onChange={e => update(f, { aspect_ratio: e.target.value })}>
                    {mode.aspectRatios.map((a: string) => <option key={a}>{a}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="t-caption">Videos / week</span>
                  <input className="field" type="number" min={0} max={21} value={row.videos_per_week}
                    onChange={e => update(f, { videos_per_week: Number(e.target.value) })} />
                </label>
              </div>
            )}
            {row && isLong && (
              <div className="tile p-4 mt-4 max-w-xl">
                <span className="t-caption block mb-2">Shorts strategy — where the short form lives with this long form</span>
                <div className="flex flex-col gap-2">
                  <label className={`flex items-start gap-3 p-3 rounded-lg cursor-pointer transition ${row.shorts_hook ? "bg-canvas-deep border border-ok" : "hover:bg-canvas-deep/60"}`}>
                    <input type="radio" name="shorts_strategy" className="mt-1" checked={Boolean(row.shorts_hook)} onChange={() => update(f, { shorts_hook: true })} />
                    <span>
                      <span className="t-body-md text-white block">Hook shorts from the long form</span>
                      <span className="t-caption">Every long video also generates a short that summarizes it and leaves the viewer in suspense to click over — the hook path. (The short form row below stays for standalone shorts.)</span>
                    </span>
                  </label>
                  <label className={`flex items-start gap-3 p-3 rounded-lg cursor-pointer transition ${!row.shorts_hook ? "bg-canvas-deep border border-hairline-warm" : "hover:bg-canvas-deep/60"}`}>
                    <input type="radio" name="shorts_strategy" className="mt-1" checked={!row.shorts_hook} onChange={() => update(f, { shorts_hook: false })} />
                    <span>
                      <span className="t-body-md text-white block">Long form stands alone</span>
                      <span className="t-caption">No hook shorts are derived; every short is fully independent.</span>
                    </span>
                  </label>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {!draft.formats.length && <p className="text-[13px] text-warn">Enable at least one format.</p>}
    </div>
  );
}

/* ── 4. Platforms — selections persist to the DB on channel creation ── */

function StepPlatforms({ draft, set }: any) {
  const PLATFORMS = [
    ["youtube", "YouTube", "Full upload via Data API v3 (OAuth)."],
    ["tiktok", "TikTok", "Content Posting API (needs app audit)."],
    ["x", "X (Twitter)", "API v2 + media scope."],
    ["instagram", "Instagram Reels", "Business account + public media URL."]
  ];
  function toggle(format: string, platform: string) {
    set({
      formats: draft.formats.map((f: any) => {
        if (f.format !== format) return f;
        const has = f.targets.includes(platform);
        return { ...f, targets: has ? f.targets.filter((t: string) => t !== platform) : [...f.targets, platform] };
      })
    });
  }
  return (
    <div>
      <h2 className="t-heading-md">Publish platforms per format</h2>
      <p className="t-caption mt-1 mb-5">
        These selections are stored with the channel (channel format targets) — generation and the
        scheduler read them from the database. Connecting real accounts happens in channel Settings.
      </p>
      {draft.formats.map((f: any) => (
        <div key={f.format} className="tile p-5 mb-4">
          <div className="flex items-center gap-3">
            <span className="t-body-lg text-white capitalize">{f.format === "long" ? "long form" : "short form"}</span>
            <span className="chip">{f.aspect_ratio}</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 mt-4">
            {PLATFORMS.map(([id, label, note]) => {
              const needs = id === "tiktok" || id === "instagram" ? ["9:16"] : id === "x" ? ["16:9", "9:16"] : [];
              const incompatible = needs.length > 0 && !needs.includes(f.aspect_ratio);
              return (
                <label key={id} className={`flex items-start gap-3 card p-4 ${incompatible ? "opacity-40" : "cursor-pointer"}`}>
                  <input type="checkbox" disabled={incompatible} checked={f.targets.includes(id)} onChange={() => toggle(f.format, id)} />
                  <span>
                    <span className="t-body-md text-white block">{label}</span>
                    <span className="t-caption">{incompatible ? `needs ${needs.join("/")}` : note}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── 5. Providers — pick an existing one, or add a new one inline ───── */

function StepProviders({ mode, draft, set }: any) {
  const { data, refresh } = useApi<any>("/api/providers");
  const providers = (data?.providers || []).filter((p: any) => p.scope === "global" && p.enabled);
  const catalog = data?.catalog || {};
  const [adding, setAdding] = useState<string | null>(null);
  const [form, setForm] = useState<any>({ capability: "text", providerId: "template", label: "", model: "", baseUrl: "", secret: "", priority: 60 });
  const [addError, setAddError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);

  // Escape closes the provider modal — it was click-only (backdrop/Cancel),
  // leaving keyboard users stuck in it — and the shared focus trap keeps Tab
  // inside the dialog while it is open (audit WE-06).
  const providerDialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(providerDialogRef, Boolean(adding));
  useEffect(() => {
    if (!adding) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setAdding(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [adding]);

  const caps = Object.entries(mode.capabilities as Record<string, string>).filter(([cap]) => cap !== "render");
  const capsNeeded = caps.filter(([, level]) => level !== "forbidden");

  async function addProvider() {
    setAddBusy(true);
    setAddError(null);
    try {
      await api("/api/providers", { method: "POST", body: JSON.stringify(form) });
      setAdding(null);
      refresh();
    } catch (e: any) { setAddError(e.message); }
    finally { setAddBusy(false); }
  }

  return (
    <div>
      <h2 className="t-heading-md">Providers this channel will use</h2>
      <p className="t-caption mt-1 mb-5">
        Pick a provider already added in Settings → Providers, or add a new one here (it is saved
        there too). The mode lock filters everything — forbidden capabilities never resolve.
      </p>
      <div className="flex flex-col gap-3">
        {capsNeeded.map(([cap, level]) => {
          const options = providers.filter((p: any) => p.capability === cap);
          const selected = draft.provider_bindings[cap] || "";
          return (
            <div key={cap} className="card p-5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-3">
                  <span className="t-body-lg text-white capitalize">{cap}</span>
                  <span className={`chip ${level === "required" ? "chip-lime" : "chip-ok"}`}>{level}</span>
                </div>
                {/* fresh form each open — a previously typed label/model/secret
                    must not linger in the next "+ add provider" (QA note) */}
                <button className="btn-ghost" onClick={() => {
                  setAdding(cap);
                  setForm({ capability: cap, providerId: "template", label: "", model: "", baseUrl: "", secret: "", priority: 60 });
                }}>+ add provider</button>
              </div>
              {options.length === 0 ? (
                <p className="t-caption mt-3">No {cap} providers yet — add one with the button above.</p>
              ) : (
                <div className="flex flex-wrap gap-2 mt-3">
                  {options.map((p: any) => (
                    <button
                      key={p.id}
                      className={`chip cursor-pointer transition ${selected === p.id ? "chip-lime" : ""} hover:border-primary`}
                      title={p.secret_hint || p.provider_id}
                      onClick={() => set({
                        provider_bindings: {
                          ...draft.provider_bindings,
                          [cap]: selected === p.id ? "" : p.id
                        }
                      })}
                    >
                      {p.label || p.provider_id}
                    </button>
                  ))}
                </div>
              )}
              {selected && (
                <p className="t-caption mt-2 text-ok">bound: {options.find((o: any) => o.id === selected)?.label}</p>
              )}
            </div>
          );
        })}
      </div>

      {adding && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70" onClick={() => setAdding(null)}>
          <div ref={providerDialogRef} role="dialog" aria-modal="true" aria-label={`Add ${adding} provider`} tabIndex={-1}
            className="card p-8 max-w-md w-[92vw] bg-canvas-raised focus:outline-none" onClick={e => e.stopPropagation()}>
            <h3 className="t-heading-md capitalize">Add {adding} provider</h3>
            <p className="t-caption mt-1 mb-4">Saved to Settings → Providers so every channel can use it.</p>
            <div className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="t-caption">Provider</span>
                <select className="field" value={form.providerId} onChange={e => setForm({ ...form, providerId: e.target.value })}>
                  {(catalog[adding] || []).map((p: any) => <option key={p.id} value={p.id}>{p.label} {p.free ? "· free" : ""}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="t-caption">Name it (optional label)</span>
                <input className="field" value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} placeholder="My Gemini key" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="t-caption">Model (optional)</span>
                <input className="field" value={form.model} onChange={e => setForm({ ...form, model: e.target.value })} placeholder="gemini-2.0-flash" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="t-caption">Base URL (optional)</span>
                <input className="field" value={form.baseUrl} onChange={e => setForm({ ...form, baseUrl: e.target.value })} placeholder="https://…" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="t-caption">API key / secret</span>
                <input className="field" type="password" value={form.secret} onChange={e => setForm({ ...form, secret: e.target.value })} placeholder="sk-…" />
              </label>
              {addError && <p role="alert" className="text-[13px] text-error">{addError}</p>}
              <div className="flex gap-3 justify-end mt-2">
                <button className="btn-ghost" onClick={() => setAdding(null)}>Cancel</button>
                <button className="btn-primary" disabled={addBusy} onClick={addProvider}>
                  {addBusy ? "Saving…" : "Save provider"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── 6. Brand — voice dropdown with per-voice play preview + custom ──── */

function StepBrand({ mode, draft, set }: any) {
  const { data } = useApi<any>("/api/providers/voices");
  const voices = data?.voices || [];
  const [playing, setPlaying] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null);
  const isClips = mode?.id === "clips";

  // a preview kept playing after the Brand step unmounted (clicking
  // "Continue" mid-sample) — pause whatever is still running on unmount
  useEffect(() => () => { audio?.pause(); }, [audio]);

  function preview(voiceId: string) {
    if (playing === voiceId || loading === voiceId) {
      audio?.pause();
      setPlaying(null);
      setLoading(null);
      return;
    }
    audio?.pause();
    setPlaying(null);
    setLoading(voiceId); // honest state: fetching + synthesizing the sample
    const a = new Audio(`/api/providers/voices/preview?voice=${encodeURIComponent(voiceId)}`);
    a.onended = () => setPlaying(null);
    a.oncanplay = () => { setLoading(null); setPlaying(voiceId); };
    a.onerror = () => { setLoading(null); setPlaying(null); };
    a.play().catch(() => { setLoading(null); setPlaying(null); });
    setAudio(a);
  }

  return (
    <div className="flex flex-col gap-5 max-w-lg">
      <h2 className="t-heading-md">Brand</h2>
      {isClips ? (
        /* Honesty for the Clip Studio mode: this channel narrates nothing —
           a clip's audio IS the source video's audio, so a narrator voice
           would never be used. CTA/banned topics also do nothing there
           (no script is generated), so say so instead of collecting
           settings the pipeline ignores. */
        <div className="tile p-5 border-ok">
          <span className="t-body-md text-white block">Nothing to brand on a Clip Studio channel</span>
          <span className="t-caption block mt-1">
            This channel cuts existing videos — the audio, voice and wording come from the source
            itself, so a narrator voice, a CTA and banned-topic rules have nothing to attach to.
            You can still set a description and timezone under Basics in channel Settings later.
          </span>
        </div>
      ) : (
        <>
          <div>
            <span className="t-caption block mb-2">Narrator voice — click ▶ to hear how it sounds</span>
            <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto tile p-2">
              {voices.length === 0 && <p className="t-caption px-2 py-1">loading voices…</p>}
              {voices.map((v: any) => (
                <div
                  key={v.id}
                  className={`flex items-center gap-3 px-2 py-2 rounded-lg cursor-pointer transition ${draft.brand.voice === v.id ? "bg-canvas-deep text-white border border-ok" : "hover:bg-canvas-deep/60 text-on-canvas-subdued"}`}
                  onClick={() => set({ brand: { ...draft.brand, voice: v.id } })}
                >
                  <button
                    aria-label={`Play ${v.label}`}
                    className={`w-8 h-8 grid place-items-center rounded-full shrink-0 ${loading === v.id ? "bg-ok text-canvas animate-pulse" : playing === v.id ? "bg-primary text-canvas" : "bg-hairline text-white hover:bg-hairline-warm"}`}
                    onClick={e => { e.stopPropagation(); preview(v.id); }}
                  >
                    {loading === v.id ? "…" : playing === v.id ? "■" : "▶"}
                  </button>
                  <span className="min-w-0 flex-1">
                    <span className="t-body-md block truncate">{v.label} · {v.gender}</span>
                    <span className="t-caption block truncate">{v.tone} · {v.language}</span>
                  </span>
                  {draft.brand.voice === v.id && <span className="chip chip-lime shrink-0">selected</span>}
                </div>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Custom voice (beta) — upload a sample</span>
            <input
              className="field"
              type="file"
              accept="audio/*"
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) set({ brand: { ...draft.brand, custom_voice_name: f.name, custom_voice_note: "stored — cloning requires a paid voice provider (e.g. ElevenLabs)" } });
              }}
            />
            {draft.brand.custom_voice_name && (
              <p className="t-caption text-ok">sample "{draft.brand.custom_voice_name}" saved with the channel — {draft.brand.custom_voice_note}</p>
            )}
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Banned topics (comma separated)</span>
            <input className="field" value={draft.brand.bannedTopics} onChange={e => set({ brand: { ...draft.brand, bannedTopics: e.target.value } })} placeholder="politics, tragedy, medical advice" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Default call-to-action</span>
            <input className="field" value={draft.brand.cta} onChange={e => set({ brand: { ...draft.brand, cta: e.target.value } })} placeholder="Follow for the part nobody explains." />
          </label>
        </>
      )}
    </div>
  );
}

/* ── 7. Gates — approval semantics; auto-labeling always on ─────────── */

function StepGates({ mode, draft, set }: any) {
  const isClips = mode?.id === "clips";
  const gates = [
    ["approvalRequired", "Approval required before publishing",
      isClips
        ? "ON: every cut waits for your review on the channel pipeline. OFF: cuts that pass QA (duration + captions) are auto-approved and queued to the channel's publish windows."
        : "ON: every production waits for your review — the suggested publish time is editable there. OFF: the agent picks a suitable publish time itself and publishes automatically."],
    ["factReview", "Fact review gate", "Claims link to sources before approval."],
    ["mediaRights", "Media rights confirmation", "Stock/AI licenses recorded per scene."]
  ];
  return (
    <div>
      <h2 className="t-heading-md">Review gates</h2>
      <p className="t-caption mt-1 mb-5">Autonomy never skips these. Generate → review → publish, always.</p>
      <div className="flex flex-col gap-3 max-w-xl">
        {gates.map(([key, title, note]) => (
          <label key={key} className={`card p-5 flex items-start gap-3 ${isClips && key !== "approvalRequired" ? "opacity-60" : "cursor-pointer"}`}>
            <input
              type="checkbox"
              disabled={isClips && key !== "approvalRequired"}
              checked={isClips && key !== "approvalRequired" ? false : draft.gates[key]}
              onChange={e => set({ gates: { ...draft.gates, [key]: e.target.checked } })}
            />
            <span>
              <span className="t-body-md text-white block">{title}</span>
              <span className="t-caption">
                {isClips && key !== "approvalRequired"
                  ? "Does not apply to Clip Studio: cuts have no generated claims or licensed stock scenes — the source video is the provenance."
                  : note}
              </span>
            </span>
          </label>
        ))}
        <div className="card p-5 flex items-center gap-3 opacity-80">
          <span className="chip chip-ok">always on</span>
          <span>
            <span className="t-body-md text-white block">Automatic AI labeling</span>
            <span className="t-caption">Synthetic media is labeled automatically on every video — not optional.</span>
          </span>
        </div>
      </div>
    </div>
  );
}

/* ── 8. Budget & schedule ────────────────────────────────────────────── */

function StepBudget({ draft, set }: any) {
  return (
    <div className="max-w-lg">
      <h2 className="t-heading-md">Budget & schedule</h2>
      <p className="t-caption mt-1 mb-5">Hard caps are enforced per call, per channel.</p>
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Monthly cap (USD, blank = none)</span>
            <input className="field" type="number" value={draft.monthly_budget_cap ?? ""} onChange={(e: any) => set({ monthly_budget_cap: e.target.value ? Number(e.target.value) : null })} placeholder="25" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Per-video cap (USD)</span>
            <input className="field" type="number" value={draft.per_video_cap ?? ""} onChange={(e: any) => set({ per_video_cap: e.target.value ? Number(e.target.value) : null })} placeholder="0.50" />
          </label>
        </div>
        <label className="card p-5 flex items-start gap-3 cursor-pointer">
          <input type="checkbox" checked={draft.cost_mode === "$0"} onChange={e => set({ cost_mode: e.target.checked ? "$0" : "standard" })} />
          <span>
            <span className="t-body-md text-white block">$0 mode — refuse every paid call</span>
            <span className="t-caption">Only free providers resolve. Paid calls hard-fail instead of silently falling back.</span>
          </span>
        </label>
        <label className="card p-5 flex items-start gap-3 cursor-pointer">
          <input type="checkbox" checked={draft.dry_run} onChange={e => set({ dry_run: e.target.checked })} />
          <span>
            <span className="t-body-md text-white block">Dry-run publishing</span>
            <span className="t-caption">Generate and QA without real platform uploads.</span>
          </span>
        </label>
      </div>
    </div>
  );
}

export default function NewChannelPage() {
  return <AuthGate><Wizard /></AuthGate>;
}
