# The clock model — how the stickman engine times a video

This is the engine model adopted from the animated-shorts-kit report
(Windows agent, Remotion + three.js). Our port is deliberately
lightweight — pure Node, SVG drawn per frame, rasterized with sharp,
encoded with ffmpeg. No browser, no WebGL, no build step. Same clock,
cheaper machine.

## The reference toolbelt → what we use here

| The kit (report) | What it did | This repo |
|---|---|---|
| Remotion `<Video>` + three.js | deterministic per-frame 3D draws | `shots_frames.mjs` renders one SVG per frame at 30 fps |
| `core/clock.ts` (`TOTAL`, `shotAt`, `warp`) | voice is the clock | `clock.mjs` — `buildTimeline()`, `shotAt()` |
| `tools/timeline.py` (Whisper → WORDS) | word timestamps from ASR | edge-tts word boundary subtitles (`tts.mjs`), no ASR pass needed |
| silence-anchored word interpolation | fallback timing | `distributeWords()` — length-weighted inside each scene |
| `chars/rig.tsx` ACTS | idle, walk, point, pull, present, cheer, wink, tired, slump | `rig.mjs` — same act set, pose targets crossfaded over 0.25 s |
| `camera/takes_api.ts` `K(at, …)` | camera solved per shot | `takes.mjs` — framing presets + eased push (wide→1.04, close→1.10) |
| `check/gates.ts` (LOGIC FLOOR CROP …) | staging inspected before render | `gates.mjs` — CROP / LOGIC / FLOOR, auto-clamped, count reported to QA |
| `timeline.ts` CAPS (`WORDS[CAPS[i][0]][1] <= t`) | 1–3 lowercase words, hard swap | `clock.mjs` `buildCaps()` + `captions.mjs` `hardswap` style (white, fat black stroke) |
| ffmpeg posters from rendered frames | thumbnails ARE video stills | `stageFinalize` — frame grab at a word-timed caption moment |
| `npx remotion ffmpeg` silencedetect | audio measurements | `ffprobeJson` / `probeDuration` (`engines/ffmpeg.mjs`) |

## The pipeline contract

```
script scenes (kind, narration, on_screen)
        │  voice stage: edge-tts per scene → REAL durations + word events
        ▼
buildTimeline({ scenes })          ← clock.mjs
  WORDS      [{word, start, end}]      seconds of real voice
  SHOT_REAL  one shot per scene, cut on the scene's spoken boundary
  CAPS       1–3 word hard-swap groups
  TOTAL      ceil(voiceEnd × 30)
        │
        ▼
stageShot(scene) + runGates()      ← shots_frames.mjs / gates.mjs
  cast acts in LOCAL time (walk-in 0→0.7 s, beat acts after)
  camera take per scene kind (hook=wide, twist=close on speaker)
        │
        ▼
every frame f: characterAt(t) + cameraAt(t) → SVG → sharp → PNG
        │
        ▼
encodeFrames per shot → concatSegments (hard cuts, caption-safe)
        │
        ▼
captions (.ass hardswap, word-timed) + narration mix (-14 LUFS)
        │
        ▼
finalMux + thumbnail = frame of the finished video at a caption moment
```

## What is deliberately different from the kit

- **2D SVG instead of 3D.** The kit's three.js scenes become SVG
  primitives (same character language: big white unlit heads, bean
  bodies, thick ink outlines). Identical reruns, zero dependencies.
- **No ASR pass.** The kit transcribed its voice file because the voice
  was pre-recorded. Ours synthesizes narration per scene, so the TTS
  engine hands us word boundaries directly — one less model, and the
  timing is exact rather than interpolated.
- **Draw-order fix.** The kit's raised arms hid behind the oversized
  head (their honest-limit #1). Our rig draws raised arms after the
  head, so point / present / cheer always read.
- **The 3D variant** of this mode keeps the previous depth-set
  ken-burns route — the animated shots stage is the 2D variant, and
  narration > 75 s falls back to stills with a recorded warning (frame
  budget guard).

## Commands

```
# one real render per demo channel (what the seed runs)
node apps/api/scripts/render-demo.mjs --slug what-if-lab

# re-render, ignoring the existing demo production
node apps/api/scripts/render-demo.mjs --slug money-curiosities --force
```
