# Stickman — one mode, 2D or 3D sets, per video

A cast of stick-figure characters acts out the script.

## One mode — two render styles (user spec)
- **2D** (`variant: '2d'`): flat SVG cast over drawn sets. Always free.
- **3D** (`variant: '3d'`): the same cast inside saturated 3D sets —
  Blender/EEVEE renders when installed, SVG-with-depth otherwise.

The variant is chosen PER VIDEO (`ctx.channel.settings.stickman_variant`
default, `ctx.overrides.stickman_variant` per generation) — it never changes
the mode and never invalidates the channel.

## Style bible (measured from the two kits in `assets/`)
- cut every 1.5–2.5s; camera never stops moving
- faces: pure white, unlit; bean bodies; hats from the locked set
- 3+ characters on screen in ≥25% of frames (crowd every 4th scene)
- master loudness −14 LUFS integrated, true peak −2 dB
- word rate ~3.7 words/s
- story skeleton: hook → context → escalation → wait → twist → analogy →
  callback. No CTA.
See `assets/ricksclips-style/RULEBOOK.md` (character lock, motion rules),
`assets/ricksclips-style/docs/01_STYLE_BIBLE.md`,
`assets/ricksclips-style/docs/07_RICKS_DEEP_STUDY.md` (measured targets),
`assets/stickman-whatif-studio/stickman_guide.md` (the full one-paste
production guide), `assets/stickman-whatif-studio/rater/RATER_PROMPT.md`
(the blind rater that scores the output on 8 rows).

## Pipeline stages
`plan → script → packaging → voice → scene_plan → svg_frames → concat → captions → finalize → qa`

`svg_frames` (variant **2d**) renders ANIMATED shots — the clock-model
engine ported from the animated-shorts-kit (`docs/CLOCK_MODEL.md`):
word timings from edge-tts drive the cut, characters act over local
time (`clock.mjs`, `rig.mjs`), each shot gets a camera take with a slow
push (`takes.mjs`), and gates clamp the staging before render
(`gates.mjs`). Every frame is drawn and rasterized at 30 fps — no
still-image ken-burns.

Variant **3d** keeps the depth-set ken-burns route (one SVG per scene),
as does any narration longer than the 75 s frame-budget guard.

