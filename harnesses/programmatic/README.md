# Programmatic — code-rendered motion design

Deterministic, reproducible motion design: the video is a function of
(seed, script) — the same inputs always produce the same frames.

## Pipeline stages
`plan → script → packaging → voice → scene_plan → code_render → concat → captions → finalize → qa`

`code_render` draws each scene with the deterministic renderer (SVG →
PNG frames, seeded), so QA can re-render and compare hashes (scene-level
`deterministic_scene` check).

