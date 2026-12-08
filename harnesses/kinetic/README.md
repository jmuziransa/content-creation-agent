# Kinetic Captions — the text IS the visual

Bold word-by-word typography with beat-synced emphasis. Per the user
spec: only kinetic typography, with a subtle 3D imaging background (a slow
depth-gradient behind the words — never stock footage, never images).

## Pipeline stages
`plan → script → packaging → voice → scene_plan → kinetic_frames → concat → captions → finalize → qa`

`kinetic_frames` builds per-word SVG typography (`kineticSvgFor` in
`harnesses/_shared/index.mjs`) over an animated gradient with a depth
gradient (`gradientBackground({ motion: 'kenburns' })`).

