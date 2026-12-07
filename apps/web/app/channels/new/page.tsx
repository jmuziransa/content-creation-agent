"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { AuthGate } from "@/components/auth-gate";

interface ModeInfo {
  id: string; label: string; description: string;
  formats: string[]; aspectRatios: string[]; costProfile: string;
  capabilities: Record<string, string>;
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
  useMemo(() => {
    api("/api/channels/catalog").then(d => setModes(d.modes)).catch(e => setError(e.message));
    api("/api/channels/niches").then(d => setNiches(d.niches)).catch(() => {});
    return null;
  }, []);

  // draft state
  const [draft, setDraft] = useState<any>({
    name: "", slug: "", niche_id: "", niche_custom: "", description: "",
    language: "en", timezone: "UTC",
    mode_id: "stickman_code", harness_id: "stickman_svg", engine_id: "",
    cost_mode: "$0",
    formats: [],
    brand: { voice: "narrator-neutral", bannedTopics: "", cta: "" },
    gates: { approvalRequired: true, factReview: true, mediaRights: true, aiDisclosure: "auto" },
    monthly_budget_cap: null, per_video_cap: null, dry_run: false
  });

  const selectedMode: ModeInfo | undefined = modes?.find(m => m.id === draft.mode_id);
  const selectedHarness = selectedMode?.harnesses?.find(h => h.id === draft.harness_id) || selectedMode?.harnesses?.find(h => h.default);
  const engineAvailable = selectedHarness?.engineStatus?.available;

  const set = (patch: Partial<any>) => setDraft((d: any) => ({ ...d, ...patch }));

  function pickMode(modeId: string) {
    const mode = modes?.find(m => m.id === modeId);
    const harness = mode?.harnesses.find(h => h.default) || mode?.harnesses[0];
    setDraft((d: any) => ({
      ...d,
      mode_id: modeId,
      harness_id: harness?.id,
      engine_id: harness?.engine,
      // reset formats to the mode's first supported format
      formats: mode?.formats.map(f => defaultFormatRow(f, mode)) || []
    }));
  }

  function defaultFormatRow(format: string, mode: ModeInfo) {
    const aspect = mode.aspectRatios.includes("9:16") ? "9:16" : mode.aspectRatios[0];
    const bound = (mode as any).duration?.[format];
    const max = format === "short" ? Math.min(bound?.[1] ?? 60, 60) : Math.min(bound?.[1] ?? 600, 600);
    return {
      format,
      max_duration_seconds: max,
      aspect_ratio: aspect,
      caption_style: "kinetic-pop",
      videos_per_week: 3,
      publish_windows: format === "short" ? ["09:00", "18:00"] : ["10:00"],
      targets: format === "short" ? ["youtube", "tiktok"] : ["youtube"]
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
      <p className="t-body-md text-[#8a8781] mt-1">
        Eight steps. At the end, the channel is locked to one mode / harness / engine.
      </p>

      {/* step rail */}
      <div className="flex gap-1 mt-8 overflow-x-auto pb-1">
        {STEPS.map((s, i) => (
          <button
            key={s}
            onClick={() => setStep(i)}
            className={`whitespace-nowrap t-caption px-3 py-2 rounded-full border ${i === step ? "border-[#ccff00] text-[#ccff00]" : i < step ? "border-[#4d4a46] text-[#d9d9d9]" : "border-[#35322d] text-[#8a8781]"}`}
          >
            {i + 1}. {s}
          </button>
        ))}
      </div>

      <div className="card p-8 mt-6 min-h-[380px]">
        {step === 0 && (
          <StepIdentity draft={draft} set={set} niches={niches || []} />
        )}
        {step === 1 && modes && (
          <StepMode modes={modes} draft={draft} pickMode={pickMode} set={set} />
        )}
        {step === 2 && selectedMode && (
          <StepFormats mode={selectedMode} draft={draft} set={set} />
        )}
        {step === 3 && (
          <StepPlatforms draft={draft} set={set} />
        )}
        {step === 4 && selectedMode && (
          <StepProviders mode={selectedMode} />
        )}
        {step === 5 && (
          <StepBrand draft={draft} set={set} />
        )}
        {step === 6 && (
          <StepGates draft={draft} set={set} />
        )}
        {step === 7 && (
          <StepBudget draft={draft} set={set} />
        )}
      </div>

      {error && <p className="text-[13px] text-[#ff6b5e] mt-4">{error}</p>}

      <div className="flex items-center justify-between mt-6">
        <button className="btn-ghost" disabled={step === 0} onClick={() => setStep(s => s - 1)}>← Back</button>
        {step < STEPS.length - 1 ? (
          <button className="btn-primary" disabled={step === 0 && (!draft.name || draft.name.length < 2)} onClick={() => setStep(s => s + 1)}>Continue →</button>
        ) : (
          <button className="btn-primary" disabled={busy || !draft.name || !draft.formats.length} onClick={submit}>
            {busy ? "Creating channel…" : "Create channel"}
          </button>
        )}
      </div>
    </main>
  );
}

/* ── steps ─────────────────────────────────────────────────────────── */

function StepIdentity({ draft, set, niches }: any) {
  return (
    <div className="flex flex-col gap-5 max-w-lg">
      <h2 className="t-heading-md">Identity</h2>
      <label className="flex flex-col gap-1.5">
        <span className="t-caption">Channel name *</span>
        <input className="field" value={draft.name} onChange={e => set({ name: e.target.value })} placeholder="What If Lab" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="t-caption">Slug (a-z, 0-9, -)</span>
        <input className="field" value={draft.slug} onChange={e => set({ slug: e.target.value.replace(/[^a-z0-9-]/g, "") })} placeholder="what-if-lab" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="t-caption">Niche preset</span>
        <select className="field" value={draft.niche_id} onChange={e => set({ niche_id: e.target.value })}>
          <option value="">— pick or write your own below —</option>
          {niches.map((n: any) => <option key={n.id} value={n.id}>{n.label}</option>)}
        </select>
      </label>
      {!draft.niche_id && (
        <label className="flex flex-col gap-1.5">
          <span className="t-caption">Custom niche</span>
          <input className="field" value={draft.niche_custom} onChange={e => set({ niche_custom: e.target.value })} placeholder="counterfactual history" />
        </label>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="t-caption">Description</span>
        <textarea className="field" rows={2} value={draft.description} onChange={e => set({ description: e.target.value })} placeholder="Counterfactual history shorts with a stick-figure cast" />
      </label>
      <div className="grid grid-cols-2 gap-4">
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

function StepMode({ modes, draft, pickMode, set }: any) {
  return (
    <div>
      <h2 className="t-heading-md">Pick the visual mode — this is the lock</h2>
      <p className="t-caption mt-1 mb-5">
        The mode decides which providers exist at all. Stickman has no image or video, structurally.
      </p>
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {modes.map((m: ModeInfo) => {
          const active = draft.mode_id === m.id;
          const freeHarn = m.harnesses.find(h => h.engineStatus.available);
          return (
            <button
              key={m.id}
              onClick={() => pickMode(m.id)}
              className={`text-left tile p-5 transition ${active ? "border-[#ccff00]" : freeHarn ? "" : "opacity-40"}`}
            >
              <div className="flex items-center justify-between">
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
              {!freeHarn && <p className="text-[11px] text-[#e8b35a] mt-2">engine not installed on this machine</p>}
            </button>
          );
        })}
      </div>

      {draft.mode_id && (
        <div className="mt-8 max-w-lg">
          <h3 className="t-body-lg">Harness & engine</h3>
          <p className="t-caption mt-1">The implementation for the mode. Unavailable engines are honest about it.</p>
          <div className="flex flex-col gap-2 mt-3">
            {modes.find((m: ModeInfo) => m.id === draft.mode_id)?.harnesses.map((h: any) => (
              <label key={h.id} className={`flex items-center justify-between gap-3 tile p-4 cursor-pointer ${!h.engineStatus.available ? "opacity-50" : ""}`}>
                <span className="flex items-center gap-3">
                  <input type="radio" name="harness" checked={draft.harness_id === h.id} disabled={!h.engineStatus.available}
                    onChange={() => set({ harness_id: h.id, engine_id: h.engine })} />
                  <span>
                    <span className="t-body-md text-white block">{h.id}</span>
                    <span className="t-caption">engine: {h.engine}</span>
                  </span>
                </span>
                <span className="flex gap-2">
                  <span className="chip">{h.paid ? "paid path" : "free"}</span>
                  {!h.engineStatus.available && <span className="chip chip-warn">unavailable</span>}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StepFormats({ mode, draft, set }: any) {
  function update(format: string, patch: any) {
    set({
      formats: draft.formats.map((f: any) => f.format === format ? { ...f, ...patch } : f)
    });
  }
  function toggleFormat(format: string) {
    const has = draft.formats.some((f: any) => f.format === format);
    if (has) {
      set({ formats: draft.formats.filter((f: any) => f.format !== format) });
    } else if (mode.formats.includes(format)) {
      set({ formats: [...draft.formats, defaultRow(format)] });
    }
  }
  function defaultRow(format: string) {
    const aspect = mode.aspectRatios.includes("9:16") ? "9:16" : mode.aspectRatios[0];
    const bound = mode.duration?.[format] || [15, 60];
    return {
      format,
      max_duration_seconds: Math.min(format === "short" ? 60 : 600, bound[1]),
      aspect_ratio: aspect,
      caption_style: "kinetic-pop",
      videos_per_week: 3,
      publish_windows: format === "short" ? ["09:00", "18:00"] : ["10:00"],
      targets: format === "short" ? ["youtube", "tiktok"] : ["youtube"]
    };
  }
  return (
    <div>
      <h2 className="t-heading-md">Formats</h2>
      <p className="t-caption mt-1 mb-5">{mode.label} supports: {mode.formats.join(", ")}</p>
      {mode.formats.map((f: string) => {
        const row = draft.formats.find((x: any) => x.format === f);
        const bound = mode.duration?.[f] || [];
        return (
          <div key={f} className="tile p-5 mb-4">
            <label className="flex items-center gap-3">
              <input type="checkbox" checked={Boolean(row)} onChange={() => toggleFormat(f)} />
              <span className="t-body-lg text-white capitalize">{f} form</span>
              {bound.length === 2 && <span className="chip">{bound[0]}–{bound[1]}s</span>}
            </label>
            {row && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
                <label className="flex flex-col gap-1.5">
                  <span className="t-caption">Max duration (s)</span>
                  <input className="field" type="number" value={row.max_duration_seconds}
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
                  <input className="field" type="number" value={row.videos_per_week} onChange={e => update(f, { videos_per_week: Number(e.target.value) })} />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="t-caption">Caption style</span>
                  <select className="field" value={row.caption_style} onChange={e => update(f, { caption_style: e.target.value })}>
                    {["kinetic-pop", "karaoke-bold", "clean-bottom", "classic-srt"].map(s => <option key={s}>{s}</option>)}
                  </select>
                </label>
              </div>
            )}
          </div>
        );
      })}
      {!draft.formats.length && <p className="text-[13px] text-[#e8b35a]">Enable at least one format.</p>}
    </div>
  );
}

function StepPlatforms({ draft, set }: any) {
  const PLATFORMS = [
    ["youtube", "YouTube", "Full upload via Data API v3 (OAuth)."],
    ["tiktok", "TikTok", "Adapter present; needs Content Posting API app audit."],
    ["x", "X (Twitter)", "Adapter present; needs API v2 app + media scope."],
    ["instagram", "Instagram Reels", "Needs Business account + public media URL."]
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
        Platform capability checks run here, not at publish time. Connecting accounts happens later in channel Settings.
      </p>
      {draft.formats.map((f: any) => (
        <div key={f.format} className="tile p-5 mb-4">
          <div className="flex items-center gap-3">
            <span className="t-body-lg text-white capitalize">{f.format}</span>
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

function StepProviders({ mode }: any) {
  const caps = Object.entries(mode.capabilities as Record<string, string>);
  return (
    <div>
      <h2 className="t-heading-md">Providers this channel will need</h2>
      <p className="t-caption mt-1 mb-5">
        Channels inherit global providers. The mode lock filters them — forbidden capabilities never resolve.
      </p>
      <div className="flex flex-col gap-3">
        {caps.map(([cap, level]) => (
          <div key={cap} className="card p-5 flex items-center justify-between">
            <span className="t-body-lg text-white capitalize">{cap}</span>
            <span className={`chip ${level === "forbidden" ? "chip-error" : level === "required" ? "chip-lime" : "chip-ok"}`}>
              {level === "forbidden" ? "structurally absent" : level}
            </span>
          </div>
        ))}
      </div>
      <p className="t-caption mt-5">
        Free defaults already installed: Local Script Templates (text), Edge-TTS (voice), procedural music.
        Add paid keys later in <a className="a-lime" href="/settings/providers">Settings → Providers</a>.
      </p>
    </div>
  );
}

function StepBrand({ draft, set }: any) {
  return (
    <div className="flex flex-col gap-5 max-w-lg">
      <h2 className="t-heading-md">Brand</h2>
      <label className="flex flex-col gap-1.5">
        <span className="t-caption">Narrator voice style</span>
        <select className="field" value={draft.brand.voice} onChange={e => set({ brand: { ...draft.brand, voice: e.target.value } })}>
          {["narrator-neutral", "narrator-warm", "energetic", "calm", "documentary"].map(v => <option key={v}>{v}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="t-caption">Banned topics (comma separated)</span>
        <input className="field" value={draft.brand.bannedTopics} onChange={e => set({ brand: { ...draft.brand, bannedTopics: e.target.value } })} placeholder="politics, tragedy, medical advice" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="t-caption">Default call-to-action</span>
        <input className="field" value={draft.brand.cta} onChange={e => set({ brand: { ...draft.brand, cta: e.target.value } })} placeholder="Follow for the part nobody explains." />
      </label>
    </div>
  );
}

function StepGates({ draft, set }: any) {
  const gates = [
    ["approvalRequired", "Approval required before publishing", "A human approves every production."],
    ["factReview", "Fact review gate", "Claims link to sources before approval."],
    ["mediaRights", "Media rights confirmation", "Stock/AI licenses recorded per scene."],
    ["aiDisclosure", "AI disclosure", "auto label for synthetic media"]
  ];
  return (
    <div>
      <h2 className="t-heading-md">Review gates</h2>
      <p className="t-caption mt-1 mb-5">Defaults inherited from the studio. Autonomy never skips these.</p>
      <div className="flex flex-col gap-3 max-w-xl">
        {gates.map(([key, title, note]) => (
          <label key={key} className="card p-5 flex items-start gap-3 cursor-pointer">
            {key === "aiDisclosure" ? (
              <>
                <select className="field w-36" value={draft.gates.aiDisclosure} onChange={e => set({ gates: { ...draft.gates, aiDisclosure: e.target.value } })}>
                  {["auto", "always", "never"].map(v => <option key={v}>{v}</option>)}
                </select>
                <span>
                  <span className="t-body-md text-white block">{title}</span>
                  <span className="t-caption">{note}</span>
                </span>
              </>
            ) : (
              <>
                <input type="checkbox" checked={draft.gates[key]} onChange={e => set({ gates: { ...draft.gates, [key]: e.target.checked } })} />
                <span>
                  <span className="t-body-md text-white block">{title}</span>
                  <span className="t-caption">{note}</span>
                </span>
              </>
            )}
          </label>
        ))}
      </div>
    </div>
  );
}

function StepBudget({ draft, set }: any) {
  return (
    <div className="max-w-lg">
      <h2 className="t-heading-md">Budget & schedule</h2>
      <p className="t-caption mt-1 mb-5">Hard caps are enforced per call, per channel.</p>
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Monthly cap (USD, blank = none)</span>
            <input className="field" type="number" value={draft.monthly_budget_cap ?? ""} onChange={e => set({ monthly_budget_cap: e.target.value ? Number(e.target.value) : null })} placeholder="25" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Per-video cap (USD)</span>
            <input className="field" type="number" value={draft.per_video_cap ?? ""} onChange={e => set({ per_video_cap: e.target.value ? Number(e.target.value) : null })} placeholder="0.50" />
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
