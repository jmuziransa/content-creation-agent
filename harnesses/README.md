# Harnesses — one folder per mode, engine included

The mode a channel picks IS the harness it runs. When a channel generates a
video, the runner enters **this folder's `<mode>/engine.mjs`** and executes
the stage plan it finds there. Nothing else runs.

```
harnesses/
  README.md                 ← you are here: the contract
  _shared/                  ← shared SVG builders (stickman, kinetic, ambient)
  stock_slideshow/          ← engine.mjs + README + AGENTS + sounds + effects + sources.json
  ai_image_slideshow/
  stickman/                 ← engine.mjs + README + AGENTS + 2d/ + 3d/ + maps/ + assets/ + sounds + effects
  animations/               ← engine.mjs + README + AGENTS + geo/ (the full map-style kit) + sounds + effects
  screen_demo/
  kinetic/
  b_roll/                   ← engine.mjs + sources.json (5+ stock clip sources) + sounds + effects
  programmatic/
```

## The contract (what every harness must provide)

`engine.mjs` exports one class extending `ModeHarness`
(`apps/api/src/harness/contract.mjs`):

| member | meaning |
|---|---|
| `static id` | the mode id (`stickman`, `b_roll`, …) |
| `static modeId` | same value — one engine per mode |
| `static engineId` | the render engine class: `ffmpeg`, `svg`, `playwright`, `remotion`, `manim` |
| `static label` | human label shown in readiness checks |
| `static stagePlan()` | ordered stage names the runner walks |
| `static async execute(stage, ctx)` | per-stage work; unknown stage → throw |

Stages come from `apps/api/src/pipeline/stages.mjs`
(`stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
stageCaptions, stageQA, stageConcat, stageFinalize, stageStockSearch,
stageKenburns, stageBroll, …`). A harness composes its own plan from those
and may add mode-specific stages (see `animations` → `beats` + `map_render`).

## The ctx object the runner passes in

- `ctx.channel` — the channel row (mode, settings, formats, timezone…)
- `ctx.script` — approved script: `{ scenes: [{ narration, text, keywords, segment_path }] }`
- `ctx.packaging` — title/description/tags plan
- `ctx.dirs.run` — scratch dir for intermediates
- `ctx.narrationPath`, `ctx.bgmPath` — voice + music files
- `ctx.overrides` — per-video overrides (e.g. `stickman_variant: '3d'`)

## Assets each harness owns

- `sounds/sounds.json` — which moods/SFX this mode uses (read by the music
  stage; the mix respects `lufs` + `duckUnder`)
- `effects/effects.json` — the visual effect vocabulary (transitions, motion)
- `sources.json` — (stock modes) the ≥5 free stock sources to search
- `assets/` — mode-specific kits (stickman carries the two style kits)
- `2d/`, `3d/`, `maps/` — variant-specific engines when a mode has variants

## How the runner finds a harness

`apps/api/src/engines/registry.mjs` imports every `harnesses/<mode>/engine.mjs`
and registers the exported class by its `static id`. Old mode ids (from
before this restructure) resolve through `ALIASES` so existing channels keep
running without a rewrite.
