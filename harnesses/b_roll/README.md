# B-roll Clips — related video clips under narration

While the narration runs, related small video clips play (user spec). The
clip sources are free (≥5 in `sources.json`): Pexels, Pixabay videos,
Wikimedia Commons, Coverr, Openverse.

## Pipeline stages
`plan → script → packaging → voice → scene_plan → broll_search → concat → captions → finalize → qa`

1. `broll_search` finds one clip per scene keyword from the sources.
2. `concat` normalizes each clip (resolution, fps) to the format and cuts
   to the scene duration (2–4s per clip, hard cuts).
3. `captions` burns word-synced subtitles; `mixAudio` ducks the bed.

