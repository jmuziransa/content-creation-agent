# Animations — map-explainer style (Geo All Day style)

Chibi characters on an animated world map, one never-stopping camera,
word-synced captions, per-beat sound effects. The full style kit lives in
`geo/` (Geography-Map-Style-Animations): map engine, beat interpreter,
chibi renderer, audio library, the style bible (RULEBOOK.md, STUDY.md) and
the worked examples.

## Pipeline stages
`plan → script → packaging → voice → scene_plan → beats → map_render → concat → captions → finalize → qa`

1. `beats` converts the approved script into a beat list
   (`beats.json`): `[{ t, d, caption, cam: { z, pan }, fx }]` where fx ∈
   {zoom, pan, flag, pin, route} — the grammar in `geo/docs/BEATS.md`.
2. `map_render` runs the kit's renderer (`geo/engine/render.js`,
   headless browser) to draw the animated map + chibi per beat.
3. `concat` mixes the narration with the kit's audio_lib SFX/music beds
   (`geo/audio_lib/`).

## Fallback
No headless browser → `gradientBackground` renders an animated gradient for
the narration duration with captions still burned in, and the production is
marked with a QA note. The pipeline never hard-fails.

## This mode also carries the maps vocabulary for stickman
`harnesses/stickman/maps/` shares this kit's map/flag pieces so a stickman
video can drop onto a map backdrop when the script calls for geography.

