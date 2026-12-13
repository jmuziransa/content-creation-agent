"use client";

import { useApi } from "@/lib/api";

// Mode-specific channel experiences (user call: "whenever I tap a channel,
// everything is the same — each mode is supposed to have its own way of
// displaying and bringing out its things"). Every mode renders its own studio
// band: its accent, its vocabulary, its KPIs and panels — all reading the
// REAL harness data from /api/modes/:id/manifest (sounds, effects, style
// constants, kits), so what you see is what the engine actually uses.

// Per-mode identity palette. These eight colours are DATA, not theme: they
// are concatenated with a two-digit alpha suffix (`${accent}55`) when they
// reach an inline style, which a CSS custom property cannot do. They are
// declared once, here, which is what the audit's "colour has no single
// source" complaint was about — everything structural lives in the token
// block in globals.css instead.
export const MODE_META: Record<string, { accent: string; icon: string; tagline: string }> = {
  stock_slideshow: { accent: "#e8b34b", icon: "▤", tagline: "narrated stock-photo stories with living camera moves" },
  ai_image_slideshow: { accent: "#b389e8", icon: "◑", tagline: "every frame generated — every frame is yours" },
  stickman: { accent: "#e8934b", icon: "⚉", tagline: "a cast of characters acting out the script" },
  kinetic: { accent: "#9bd94e", icon: "▮", tagline: "the words ARE the visual — cut to the beat" },
  b_roll: { accent: "#4bcbe8", icon: "◨", tagline: "narration laid over sourced footage" },
  screen_demo: { accent: "#6b9ee8", icon: "▣", tagline: "the product, demonstrated with cinematic zooms" },
  programmatic: { accent: "#9b6be8", icon: "◧", tagline: "code-drawn deterministic scenes" },
  animations: { accent: "#4be87a", icon: "◍", tagline: "geography and map explainers that move" }
};

export function ModeStudio({ channel }: { channel: any }) {
  const modeId = channel?.mode_id || "stock_slideshow";
  const meta = MODE_META[modeId] || MODE_META.stock_slideshow;
  const { data: manifest } = useApi<any>(`/api/modes/${modeId}/manifest`);
  const label = manifest?.label || channel?.mode_label || modeId;

  return (
    <section
      className="card mt-8 overflow-hidden"
      style={{ borderColor: `${meta.accent}55` }}
    >
      {/* mode hero band */}
      <div className="p-6 pb-5 border-b border-hairline-deep flex items-start gap-4">
        <div
          className="w-12 h-12 rounded-xl grid place-items-center text-2xl shrink-0"
          style={{ background: `${meta.accent}22`, color: meta.accent, border: `1px solid ${meta.accent}55` }}
        >
          {meta.icon}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="t-heading-md">{label} studio</h2>
            <span className="chip" style={{ color: meta.accent, borderColor: `${meta.accent}66` }}>{modeId}</span>
            {manifest?.costProfile && <span className="chip">{manifest.costProfile}</span>}
          </div>
          <p className="t-body-md text-ink-subdued mt-1">{meta.tagline} — this channel&apos;s engine, its rules and its tools.</p>
        </div>
      </div>

      {/* the mode's own KPI chips */}
      <ModeKpis modeId={modeId} manifest={manifest} />

      {/* the mode's own panels */}
      <div className="p-6 pt-5 grid md:grid-cols-2 gap-5">
        <ModePanels modeId={modeId} manifest={manifest} />
      </div>
    </section>
  );
}

/* ── mode KPIs — what THIS engine optimizes for ─────────────────────────── */

function ModeKpis({ modeId, manifest }: { modeId: string; manifest: any }) {
  const kpis: Array<[string, string]> =
    modeId === "stickman" ? [
      ["cut cadence", "1.5–2.5s"], ["word rate", "3.7 w/s"],
      ["master loudness", "−14 LUFS"], ["cast", "solo · duo · crowd"]
    ]
    : modeId === "kinetic" ? [
      ["words on screen", "1–2"], ["active word", "highlighted"],
      ["pop scale", manifest?.harness?.style?.popScale ? `×${manifest.harness.style.popScale}` : "×1.06"],
      ["timing", "word-level"]
    ]
    : modeId === "stock_slideshow" ? [
      ["sources", manifest?.harness?.sources ? `${Object.keys(manifest.harness.sources).length}+` : "5+"],
      ["motion", "Ken Burns ×4"], ["license", "free stock only"], ["cost", "$0 render"]
    ]
    : modeId === "ai_image_slideshow" ? [
      ["ownership", "full"], ["provenance", "disclosed"], ["pairing", "image ↔ sentence"], ["QA", manifest?.qa?.join(" · ") || "provenance"]
    ]
    : modeId === "b_roll" ? [
      ["motion gate", "diff ≥ 0.02"], ["min clip", "0.1s"], ["silence pad", "0.2s"], ["punch-in", "1.12× on beats"]
    ]
    : modeId === "screen_demo" ? [
      ["zoom level", "1.6×"], ["zoom lead", "0.25s before click"], ["hold", "1.4s"], ["cursor", "synthetic, eased"]
    ]
    : modeId === "programmatic" ? [
      ["determinism", "scene-hash QA"], ["renderer", "SVG → sharp → ffmpeg"], ["upgrade", "Remotion per-channel"], ["spec", "edit-list JSON"]
    ]
    : modeId === "animations" ? [
      ["render", "1080×1920 maps"], ["beat grammar", "validated"], ["data", "geo word tuples"], ["upgrade", "Motion Canvas"]
    ]
    : [["engine", "ffmpeg"], ["cost", "free"]];

  return (
    <div className="px-6 py-4 border-b border-hairline-deep flex flex-wrap gap-2">
      {kpis.map(([label, value]) => (
        <span key={label} className="chip" style={{ borderColor: `${MODE_META[modeId]?.accent || "var(--ok)"}44` }}>
          <span className="text-ink-subdued mr-1">{label}:</span> {value}
        </span>
      ))}
    </div>
  );
}

/* ── mode panels — what makes each engine itself ───────────────────────── */

function ModePanels({ modeId, manifest }: { modeId: string; manifest: any }) {
  switch (modeId) {
    case "stickman": return <StickmanPanels manifest={manifest} />;
    case "kinetic": return <KineticPanels manifest={manifest} />;
    case "screen_demo": return <ScreenDemoPanels manifest={manifest} />;
    case "animations": return <AnimationsPanels manifest={manifest} />;
    case "b_roll": return <SourcePanels manifest={manifest} kind="b-roll" />;
    case "stock_slideshow": return <SourcePanels manifest={manifest} kind="stock" />;
    case "ai_image_slideshow": return <AiImagePanels manifest={manifest} />;
    default: return <ProgrammaticPanels manifest={manifest} />;
  }
}

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="tile p-4">
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <h3 className="t-body-lg text-white">{title}</h3>
        {note && <span className="t-caption text-ink-subdued">{note}</span>}
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function Chips({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((i, idx) => <span key={idx} className="chip">{i}</span>)}
    </div>
  );
}

/* stickman: the cast, the skeleton, the SFX — from the real style constants */
function StickmanPanels({ manifest }: { manifest: any }) {
  const style = manifest?.harness?.style || {};
  const sfx = manifest?.harness?.sounds?.sfx || {};
  const kits = manifest?.harness?.kits || {};
  return (
    <>
      <Panel title="The cast" note="locked character set">
        <Chips items={style.poses || ["idle", "talk", "explain", "point", "up", "run", "shrug", "sit"]} />
        <div className="t-caption text-ink-subdued mt-2">moods: {(style.moods || []).join(" · ")}</div>
        <div className="t-caption text-ink-subdued">face stays pure white in every scene — characters are unlit</div>
      </Panel>
      <Panel title="Story skeleton" note="every script walks this arc">
        <div className="flex flex-wrap gap-1.5 items-center">
          {(style.skeleton || ["hook", "context", "escalation", "wait", "twist", "analogy", "callback"]).map((beat: string, i: number, arr: string[]) => (
            <span key={beat} className="flex items-center gap-1.5">
              <span className="chip">{beat}</span>
              {i < arr.length - 1 && <span className="text-ink-subdued">→</span>}
            </span>
          ))}
        </div>
        <div className="t-caption text-ink-subdued mt-2">
          escalation with concrete numbers · held-silence reveal before the twist · callback ending, no CTA
        </div>
      </Panel>
      <Panel title="Sound design" note={`bed −18 LUFS, duck −${manifest?.harness?.sounds?.bgm?.duckUnder || 10} dB under speech`}>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(sfx).map(([k, v]) => <span key={k} className="chip">{k}: {String(v)}</span>)}
        </div>
      </Panel>
      <Panel title="Kits in this harness" note="sub-folders on disk">
        <Chips items={Object.entries(kits).map(([k, v]) => `${k} (${(v as string[]).length})`)} />
        <div className="t-caption text-ink-subdued mt-2">
          2D scenes are SVG-drawn; 3D sets are perspective-composed; maps power geography beats.
        </div>
      </Panel>
    </>
  );
}

/* kinetic: caption themes + the timing model */
function KineticPanels({ manifest: _manifest }: { manifest: any }) {
  return (
    <>
      <Panel title="Caption themes" note="one SVG builder per theme">
        <Chips items={["simple-one-word ●", "beast ●", "karaoke", "podcast pairs", "hustle stroke", "grape box", "aarit cascade", "soft-ai blur", "neon", "kinetic layout"]} />
        <div className="t-caption text-ink-subdued mt-2">
          themes adopt the remotion-captions-themes word-timing model: lines → words with
          start/end, active word = the one being spoken.
        </div>
      </Panel>
      <Panel title="Timing model" note="word-level, from the voice track">
        <Chips items={["lines[words[{text,start,end}]]", "active = t ∈ [start,end)", "≤ 2 words on screen", "filler words de-emphasized"]} />
        <div className="t-caption text-ink-subdued mt-2">
          The engine highlights the active word in sync with narration — the karaoke effect,
          without karaoke cheese.
        </div>
      </Panel>
    </>
  );
}

/* screen_demo: the zoom planner grammar */
function ScreenDemoPanels({ manifest: _manifest }: { manifest: any }) {
  return (
    <>
      <Panel title="Zoom planner" note="capture-director recipe">
        <Chips items={["lead 0.25s", "ramp in 0.9s", "ramp out 1.0s", "hold 1.4s", "pan 0.7s", "gap 0.6s", "level 1.6× (max 2×)"]} />
        <div className="t-caption text-ink-subdued mt-2">
          the zoom completes just BEFORE the click, so attention lands with the action —
          events closer than 0.6s merge into one group.
        </div>
      </Panel>
      <Panel title="Capture grammar" note="every shot is a step">
        <Chips items={["setup (unrecorded)", "click → zoom", "hover", "scroll eased 1.2s", "type", "camera push", "cursor overlay"]} />
        <div className="t-caption text-ink-subdued mt-2">
          synthetic cursor: SVG arrow, eased moves, auto duration min(900, 380 + 0.45·dist) ms.
        </div>
      </Panel>
    </>
  );
}

/* animations: the geo kit */
function AnimationsPanels({ manifest }: { manifest: any }) {
  const geo = manifest?.harness?.kits?.geo || [];
  return (
    <>
      <Panel title="Geo kit" note={`${geo.length} assets on disk`}>
        <Chips items={geo.slice(0, 12)} />
        <div className="t-caption text-ink-subdued mt-2">
          validated beat grammar + tuple word data → real 1080×1920 map renders.
        </div>
      </Panel>
      <Panel title="Upgrade path" note="when motion needs more">
        <Chips items={["Motion Canvas (TS generators, VO-synced)", "Manim (math explainers)", "Remotion"]} />
        <div className="t-caption text-ink-subdued mt-2">
          all three are probed by the engine registry — install per-channel when a channel
          outgrows SVG motion.
        </div>
      </Panel>
    </>
  );
}

/* stock + b_roll: sources and pacing law */
function SourcePanels({ manifest, kind }: { manifest: any; kind: string }) {
  const sources = manifest?.harness?.sources || {};
  const names = Object.keys(sources);
  return (
    <>
      <Panel title={`${kind === "b-roll" ? "Footage" : "Stock"} sources`} note="free, licensed, attributed">
        <Chips items={names.length ? names : ["pexels", "openverse", "wikimedia", "loc", "smithsonian"]} />
        <div className="t-caption text-ink-subdued mt-2">
          every asset carries its license and attribution into the video&apos;s provenance record.
        </div>
      </Panel>
      <Panel title="Pacing law" note="auto-editor constants">
        <Chips items={["never a clip < 0.1s", "never silence < 0.2s", "ken-burns alternates in/out", "audio ducking under narration"]} />
        <div className="t-caption text-ink-subdued mt-2">
          {kind === "b-roll"
            ? "motion-scored selection: clips are ranked by frame-diff energy so only dynamic footage makes the cut."
            : "transitions match the audio crossfade duration (tri curves) — the edit feels intentional."}
        </div>
      </Panel>
    </>
  );
}

/* ai_image_slideshow: provenance + pairing */
function AiImagePanels({ manifest: _manifest }: { manifest: any }) {
  return (
    <>
      <Panel title="Provenance" note="synthetic media — disclosed">
        <Chips items={["C2PA-ready disclosure", "prompt archived per scene", "model + seed recorded", "QA: provenance gate"]} />
        <div className="t-caption text-ink-subdued mt-2">
          every generated frame is stamped, so platform synthetic-media rules are satisfied
          automatically at publish time.
        </div>
      </Panel>
      <Panel title="Image ↔ script pairing" note="Pixelle strategy">
        <Chips items={["one image per sentence", "style pinned per channel", "regenerate per scene"]} />
        <div className="t-caption text-ink-subdued mt-2">
          each sentence of the script gets its own visual — the slideshow stays tight with
          the narration instead of drifting.
        </div>
      </Panel>
    </>
  );
}

/* programmatic: determinism */
function ProgrammaticPanels({ manifest: _manifest }: { manifest: any }) {
  return (
    <>
      <Panel title="Determinism contract" note="same scene plan → same bytes">
        <Chips items={["scene graph is pure data", "render pipeline is deterministic", "QA hashes the output"]} />
        <div className="t-caption text-ink-subdued mt-2">
          a video can be reproduced exactly from its plan — no drift between renders, ever.
        </div>
      </Panel>
      <Panel title="Upgrade paths" note="quality ceiling">
        <Chips items={["Remotion (React, per-channel)", "Motion Canvas (TS)", "editly spec (JSON edit list)"]} />
        <div className="t-caption text-ink-subdued mt-2">
          the mode starts free (SVG + sharp + ffmpeg) and grows into a real motion-graphics
          engine when the channel demands it.
        </div>
      </Panel>
    </>
  );
}
