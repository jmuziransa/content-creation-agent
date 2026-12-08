# Stock Slideshow — internet-searched stills under narration

The always-renders free path. Ken Burns motion over internet-searched
stock stills while the narrator talks.

## Pipeline stages
`plan → script → packaging → voice → scene_plan → stock_search → kenburns → concat → captions → finalize → qa`

## How it renders
1. `stock_search` queries the sources in `sources.json` (≥5 free sources:
   Openverse, Wikimedia Commons, Pixabay, Pexels, loremflickr fallback) per
   scene keyword. Offline → procedural art fallback, still labeled as
   synthetic in QA.
2. `kenburns` turns each image into a motion segment
   (`kenburnsSegment({ image, durationSeconds, w, h, out })`).
3. `concat` joins segments with a 0.4s crossfade.
4. `captions` burns word-synced subtitles (safe-area aware for 9:16).
5. `mixAudio` ducks the procedural bed under the voice to the target LUFS.

## Rules (enforced structurally)
- Video capability is FORBIDDEN in this mode: no video providers ever bind.
- Every image's license is recorded per scene (media rights gate).
- If a source fails, the next source in the list is tried — never a blank
  frame; worst case a procedural card renders.

## Parameters that matter
- `max_duration_seconds` (short ≤ 60s, long ≤ 900s)
- `aspect_ratio` 9:16 / 16:9 / 1:1 — `resolutionFor()` maps it to pixels
- `videos_per_week` — scheduler cadence

