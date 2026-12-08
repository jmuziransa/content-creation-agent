# Deep research — the repos behind every harness

Researched per the user call ("deep research on these repos… pull them temporarily and
fully analyze them, especially stickman-video-director… they may be integrated in more
than one [mode]"). **12 repos were actually cloned and read at source level** (three
analysis passes: stickman cluster, clips/slideshow cluster, kinetic/screen cluster).
Everything below quotes real code from those repos — file names, formulas, thresholds.

Status legend: ● **wired in** (code already uses it) · ◐ **strategy adopted**
(we distilled the approach into our own code) · ○ **future upgrade** (deliberate next
step, with the exact integration plan).

---

## Part 1 — Deep-dives (source-read repos)

### 1.1 kaomei/stickman-video-director (10.5k★) — stickman ◐ → upgrade

Not a library: a Claude-skill workflow + deterministic Node renderer (napi-canvas +
sharp + ffmpeg). Two engines: **A** (writes prompts for video-gen models) and **B**
(agent authors JSON → bundled scripts render MP4). What we verified and are adopting:

- **Manifest v1 scene schema** (`references/autopilot-runtime.md`):
  `shots:[{start, end, layers:[], picture_motion, b3_semantics}]` with layer types
  `image/pose/text/line/arrow/underline/shadow` and declarative vector paths
  (`M/L/Q/C/Z`, nested groups, `pivotX/pivotY`, depth ≤ 8). This is the cleanest
  scene-graph model we found anywhere — the stickman/programmatic engines should
  grow toward it.
- **`keyState(l,t)` smoothstep per-property keys** (`scripts/b3-graphics.mjs`):
  every layer animates via `keys:[{t,x,y,w,angle,alpha,progress}]` with per-property
  smoothstep interpolation. Ported into our SVG builder for draw-on lines
  (`line.progress`) and B4-style before/after reveals (two matched stills, alpha
  0→1 over 0.3 s + 0.5 s readable hold — cheap "animation" without rigs).
- **5-Stage Heartbeat Engine** (`storyboard-template.md`): Golden Hook (0–3 s) →
  Disrupt Assumptions → Insider Secrets → Truth Revelation → Elevation/CTA.
  ≥ 4 of 10 "visual devices" per segment, a visible change every 2–3 s, and every
  adjacent shot pair needs a **named continuity handoff** ("preserve direction,
  height, scale, speed into the next shot"). This upgrades our
  hook → "You see" → mockery → twist → callback skeleton with a checkable gate.
- **Timing gates**: max 2.5 s inactivity (B1–B3), max 3 s per shot/state (B4),
  first-3-seconds hook gate. Matches our cutBoundsSeconds [1.5, 2.5] — keep.
- **A-mode prompt skeleton for weak LLMs** (`a1-prompt-structure.md`):
  `STYLE / TIMED SEQUENCE [0-3s][3-7s][7-10s] / AUDIO / CONSTRAINTS (STRICTLY
  FORBIDDEN: …)` + frozen verbatim Character-DNA anchors + limb-replacement rule
  ("raising the right arm replaces that arm's previous line, never leaving a
  resting arm beneath an active arm") + ≤ 3 accent colors in ordinary words (never
  hex) + icon-only/no-text rule. **This is the weak-model safety pattern our
  harness READMEs already mirror; keep enforcing.**
- **Sound system**: 774 SFX + 31 music + 85 stingers in `assets/b-audio-library/`
  with `catalog.json` per-asset tags + sha256 + license evidence. Three functional
  layers (ambience bed / Foley / emotional punctuation). Mix targets −16..−14 LUFS,
  −1..−2 dBTP — matches our STICKMAN_STYLE targets.
- **Procedural SFX WAV writer** (`makeSfx()` — LCG noise + exponential envelopes)
  and, for future lipsync: gestures anchored to **word indices** with
  anticipation/attack/hold/release phases + bilabial mouth suppression
  (`/^[bmp]/i` → amplitude × 0.1) + seeded LCG blinks (2.4–4.2 s).
- **Style preset catalog** (A1 Classic … A9 Voxel; B1 Line Art, B2 Colorful
  Hand-drawn, B3 Retro TV, B4 Survival Thriller, B5 Avatar Explainer, B6 Meme
  puppet runtime with FK pose dictionary + 2-bone IK + `ContactTimeline` prop
  handoffs, B7 Pixel, B8 Greek Myth, B9 Whiteboard). B1/B2/B9 are the ones our
  2D stickman should offer as visual presets first.

### 1.2 SyedBahjat/claude-stickman-shorts (39★, gold) — stickman ◐

Claude skill + Remotion 4 engine for 1080×1920 "You Decide" shorts. Small but the
**best ported value per line**:

- **`Stick.tsx` rig** — `Pose = {armF/armB/legF/legB: [shoulderAngle, jointBend],
  lean, headTilt}` radians + `Look = {body, band?, helmet?, glasses?, tie?…}`
  (identity = body color + one accessory; `YOU` = red arm band). Procedural
  `walk(phase, amp)` with knee `0.55·amp·max(0,cos)²` and **distance-driven phase**
  (`walkCycle = 4·LEG_LEN·sin(THIGH_SWING·amp)` — no foot sliding), `walkTo`
  settle (amp·√fade), planted-foot `gait()` over `ground(x)`, 2-bone cosine-rule
  `ik()`, world-space `reach:{handF,handB,footF,footB}` targets, `holdF/holdB`
  props attached at hands, ink = wide dark stroke under colored stroke.
  → **Port target: `harnesses/stickman/2d/` pose module** (framework-free geometry).
- **Word-anchored timing**: `LEN:[voiceFrames, gapAfter][]`, `wf(n,i)` word frames;
  captions word-by-word (≤ 4 words/page, break on punctuation), yellow keyword
  lists — same timing model as remotion-captions-themes; kinetic mode should speak
  this schema natively.
- **Voice hygiene rules** (`voiceover.mjs`): TTS → 24 kHz mono → edge trim
  (40/80 ms) → adeclick → **one linear gain to −16 LUFS, peak ≤ −1 dBFS**; word
  timing via ffmpeg silencedetect + syllable split; best-of-N takes; radio filter
  `highpass=300,lowpass=3200,acompressor`; NEVER atempo/silenceremove/loudnorm on
  voices. `makeDuck(spans, depth=0.35, ramp=8)` beds duck −14 dB under speech.
  → **Adopt verbatim in the TTS stage for every mode.**
- **Story beats** (`STORY.md`): hook 0–5 s → escalation with concrete numbers
  (HUD countdown) → numbered rule-cards + held-silence reveal → dilemma → A/B
  question → CTA; `continuity.md` (day/clock/props/alive) per episode.
- **`CLONE-ANY-VIDEO.md`** — the measure-a-format-then-rebuild workflow
  (cuts/pacing/palette/loudness) that directly informs our Inspiration feature.

### 1.3 filippocalippo/StykAnimate-App (1.6k★) — stickman 2D ○ (schemas)

Pivot/StickNodes-style animation app (Electron + Rust/WASM). Take the **data
formats**, not the app:

- **Sparse-channel overlay model** (`src/animation-channels.mjs`):
  `_styk.animation.channels[] = {id:"figure:uid:property", keys:[{tick, value,
  easing, passthrough}]}` overlaying untouched baked native frames — exactly how
  our static/ken-burns segments can gain *selective* animation without rewriting
  scenes.
- **Pose-as-angle-arrays over segment trees**: frame = `{root_x, root_y, scale,
  angles[], lengths[], bends[]}` on FK segment trees — serializable,
  IK-compatible (vs our named-pose SVG).
- **Per-key easing with bezier inversion** (`src/keyframe-easing.mjs`):
  `auto(smoothstep)/bezier[cubic-bezier binary-search inversion]/ease-in/ease-out/
  linear/constant(hold)`; discrete props forced `constant`.
- **Camera-motion clip vocabulary** (`src/camera-motion.mjs`):
  `follow/shake/handheld/wobble/impact/pulse` with params (strength, frequency,
  roughness, recovery, seed, fadeIn/Out) + follow targets with lag/deadZone/
  lookAhead/zoomFit — a ready-made JSON preset language for the ken-burns
  successor in stock_slideshow.
- **Tip-joint detection** (`figureTipJoints()` — leaf segments = hands/feet/head)
  for motion trails and auto-anchors.

### 1.4 madeindjs/stickman — stickman SVG ◐ (small)

Solid.js editor exporting self-contained **animated SVG (SMIL)**. 13 named joints,
**sparse partial keyframes** (omitted joints inherit the previous frame), limbs as
quadratic beziers (chest→elbow→hand reads more organic than polylines — trivially
portable to our SVG generator), `<animate attributeName="d">` per limb. Baked SMIL
only works for web embeds (sharp can't rasterize mid-animation) — use for landing
pages, not renders.

### 1.5 mutonby/openshorts (10.3k★) — Clip Studio ◐→upgrade

LLM shorts factory (yt-dlp → Whisper word timestamps → Gemini two-pass scoring →
reframe → ASS captions). The algorithms we verified:

- **`build_transcript_windows()`**: windows grow segment-by-segment to ~90 s
  (cap `window_seconds * 1.25`), next window starts 30 s before the previous end.
- **Two-pass scoring**: SCORE prompt = integer 0–100 with **"the 2-second test"**
  (would the first 2 seconds stop a cold viewer? filler < 30, pass ≥ 70); DETAIL
  pass enforces **STANDS ALONE** (skip clips opening on pronouns / "so anyway"),
  **DIVERSITY** (never two clips making the same point) and
  `dedupe_overlapping(ratio=0.25)` — drop clips overlapping ≥ 25 % of the shorter
  one.
- **`snap_clip_to_words()`**: snap cut points to the nearest word boundary within
  ±1.5 s, then lead/tail into surrounding silence by half the gap, capped at
  `max_lead=0.35 s / max_tail=0.45 s` — "LLMs are bad at ms arithmetic; words are
  ground truth."
- **Prod data**: users getting 4–9 clips retained 16.1 % vs 0.4 % — **clip count,
  not quality, drives retention**; `clip_count_targets`: low = `max(2, min(6,
  n//2+2))`, high = `min(12, max(4, n*2))`.
- **`SmoothedCameraman`** (9:16): safe zone = 25 % of crop width (no movement
  inside), slow pan 3.0 px/frame, fast 15.0 when diff > 50 % width,
  `JUMP_CONFIRM_FRAMES=3` to avoid reversals (−69 %); speaker stickiness
  (`raw_score = box_area/(width²·0.05)`, decay ×0.85/frame, active-speaker ×3.0,
  30-frame switch cooldown); **punch_in**: zoom 1.12 on emphasized words with
  asymmetric curve RISE 0.25 s / HOLD 1.30 s / FALL 0.55 s, beat = envelope ≥
  `median + (peak−median)·0.60`, min gap 18 s.
- **Hook placement** avoids faces: score every 0.5 % height step, cost = mean
  face-box coverage (box grown +0.15 w / +0.6 h above / +0.2 h below) + move
  penalty `0.05·|y−0.20|`, shrink (1.0, 0.85, 0.72) until cost ≤ 0.08; avoid bands
  BOTTOM_CAPTIONS (0.70–0.88) and SEAM (0.42–0.58).

### 1.6 Sangeok/ApcH — Clip Studio (podcast) ◐

Modal.com GPU podcast clipper: WhisperX large-v2 → Gemini moment prompt →
TalkNet speaker-crop → 1080×1920 ASS captions. Adopted: the **moment prompt
structure** (STRONG HOOK first 5 s — surprising claim/question/counterintuitive ·
COMPLETE PAYOFF · HIGH CONTENT DENSITY — no "um/like" · Q&A or insight moments
only · 30 s min / 50–90 s target / skip > 90 s · never trim mid-sentence ·
blacklisted openers: greetings, "So", "Moving on"); and the **±30-frame
(1.2 s) running-mean smoothing** idea for any future face/motion tracking.
Their ASS defaults (fontsize 122, MarginV 165, ≤ 5 words/line EN) feed our
caption QA thresholds. TalkNet itself is too heavy to adopt.

### 1.7 WyattBlue422/auto-editor (6.3k★) — Clip Studio, b_roll, stock ◐

Nim rewrite of the classic auto-cutter. The constants are the gold:

- **Speech gate**: per-1/30 s chunk, loudness = **max-abs sample / 32767** (peak,
  not RMS); threshold **0.04** default; `--margin 0.2 s` pads kept runs.
- **Fixpoint smoothing** (`lib/editutil.nim`): delete silence runs < 0.2 s and
  speech runs < 0.1 s, iterate until stable — **the pacing law for slideshow and
  b-roll cuts** (never leave a silence gap < 0.2 s, never a clip < 0.1 s).
- **Motion diff** (`analyze/motion.nim`): scale to 400 px wide, grayscale,
  Gaussian blur 9, frame-diff, threshold 0.02 → use to **score stock b-roll
  motion intensity** and prefer dynamic clips.
- Premiere-derived transitions: `dissolveCurve(p)` cubic Bezier, defaultEase 34,
  Rec.709 luma weights, `smooth(t)=t²(3−2t)`.
- We can also just shell out: `auto-editor --export json` returns the cut list.

### 1.8 m-bain/whisperX (24.8k★) — Clip Studio ○ (planned)

Faster-Whisper batched ASR + wav2vec2 forced alignment → word-level timestamps.
**Integration plan (already specced in the clips service)**: when YouTube has no
captions, `pip install whisperx` (torch ~1.5 GB CPU install ok) →
`whisperx audio.wav --model small --compute_type int8 --output_format json`
→ `segments[]:{start,end,text,words:[{word,start,end,score}]}` feeds
`buildSentences()` directly and unlocks openshorts-style word snapping everywhere.

### 1.9 mifi/editly (5.7k★) — stock_slideshow, b_roll, programmatic ◐

Declarative JSON5 → video. Adopted wholesale into the ffmpeg audio graph:

- **Music + VO mixing**: per-clip audio → `acrossfade=d=<transition>:c1=tri:c2=tri`
  (fade duration matches the visual transition), music via
  `atrim, adelay=<ms>:all=1, apad → amix=inputs=N:duration=first:
  dropout_transition=0:weights=<mixVolumes>`; **ducking =
  `dynaudnorm=g=5:maxgain=30`**; `outputVolume` accepts `"−10dB"`.
- **Ken Burns alternation**: in/out alternate per scene,
  `scaleFactor = 1 + zoomAmount·progress` (in) vs `1 + zoomAmount·(1−progress)`
  (out), zoomAmount 0.1; pan at fixed `1.3 + zoomAmount`; `contain-blur`
  (blurred cover background + contain foreground) is the standard pad.
- **Spec schema**: `{defaults:{duration, transition, layer, layerType{}},
  clips:[{duration, layers:[{type, start, stop}], transition}], audioTracks[]}` —
  `defaults.layerType.image` per-type defaults is the pattern our stage plans
  adopt.

### 1.10 bsewell/kinetic-titles — kinetic ◐ (constants adopted)

Remotion kinetic-title library; every value is framework-free math we can port
into `buildKineticSvg` (and per-frame variants):

- **KineticSlam**: spring `{damping:12, stiffness:80, mass:1.5}` drop −600→0;
  impact squash scaleX 1→1.15 / scaleY 1→0.9 at p∈[0.8,1]; shockwave ring scale
  0→8 opacity peak 0.6; bg flash frames [6,10,18]→[0,0.3,0]; 180 px/900 with
  `textShadow 0 4px 30px`.
- **KineticZoom** word carousel = a new per-word mode for us: scale **8→1** +
  rotation 15°→0, 20 frames/word with 10-frame overlap, accent cycle
  `["#ff3366","#33ccff","#ffcc00","#66ff66"]`, 200 px/900.
- **KineticWave**: per-letter `delay=i·3` frames, spring `{damping:10,
  stiffness:100}`, continuous `waveY = sin(f·0.15)·15`, hue cycle
  `hsl((i·30+f·2)%360, 80%, 65%)`.
- **KineticSplit** outro: letters fly center-out — `driftX = distFromCenter·80·p`,
  `driftY = sin(i·1.3)·120·p`, `rotation = distFromCenter·25°·p`, glow grows
  `0 0 ${20+p·40}px`.
- **TumbleLock** slot reveal (spin 32 f, blur 2 px mid-spin, settle spring) for
  screen_demo headline transitions; **deterministic randomness**
  (`random(seed)`, never `Math.random()`) keeps our scene-hash QA green.

### 1.11 vshukla7/remotion-captions-themes — kinetic ●◐

The caption-theme catalog. Data contract adopted as the scene_plan schema:
`lines:[{words:[{text, start, end, emphasis?}]}]`, active word =
`t ∈ [start, end)`, everything scaled by `width/1080`. **Theme registry pattern**
(one SVG-builder per theme, shared `{primaryColor, secondaryColor, fontSize}`)
replaces the single hardcoded builder — first four ported themes:

- **karaoke** — dual `<text>` + `clipPath inset(0% ${100−fill}% 0% 0%)`,
  `fill = (t−start)/(end−start)` — cheapest true karaoke.
- **beast** (MrBeast) — hardcoded `#ffff00` active, spring scale 1.15 + rotate
  −2°, `textShadow 6px 6px 0 #000` + 12 px stroke.
- **podcast** — Impact, 2-line pairs, rotating accents
  `["#FF2D6B","#FF4500","#00E676","#FF9100","#E040FB","#00B0FF","#FFEA00"]`,
  word spring 0.8→1, idle float `sin(t·0.75 Hz·2π)·1.4 px` antiphase per line.
- **simple-one-word** — only the active word centered (already our default).
Plus: hustle (stroke 12 px → 4 px on active, `paint-order="stroke fill"` in SVG),
grape (boxed plate), aarit (letter cascade `letterStart = wordStart + i·1.5` f),
soft-ai (blur 25 px → 0), gaming-stream (neon glow), kinetic-01/02 (full layout
engine: 8 anchors, collision resolve, filler-word regex
`/^(uhh|aah|um|uh|ah|oh|eh|er)$/i`, main-word = longest non-filler, side words in
script font).

### 1.12 dhanson-wp/capture-director — screen_demo ●◐

Node CLI "Screen Studio for agents": Playwright-core + CDP
`Page.startScreencast` (JPEG q95, `maxWidth/maxHeight` MUST be set or you get
CSS-size frames), ffconcat with **real per-frame durations** (VFR→CFR 30), eased
in-page scrolls (`requestAnimationFrame` + easeInOutCubic, 1200 ms), synthetic
cursor (SVG arrow, hotspot (4,3), eased `page.mouse.move` every 12 ms, auto
duration `min(900, 380 + dist·0.45)` ms, press scales 0.86), and the **zoom
planner** (`src/effects.js`, ~160 lines, zero deps):

- `level 1.6, max 2.0, on [click, hover], lead 0.25 s (zoom completes before
  the click), ramp 0.9 s in, rampOut 1.0 s, hold 1.4 s, pan 0.7 s, gap 0.6 s
  (merge events closer), focus [0.5, 0.5], padding 0.12`;
- `zoomOn:[selA, selB]` frames the **union box**, capped at
  `min(level, W/(boxW·1.12), H/(boxH·1.12))`;
- applied via ffmpeg **`perspective` filter with `interpolation=cubic:
  eval=frame`** (sub-pixel, no zoompan jitter) driven by a `piecewise()` ffmpeg
  expression compiler with easeInOutCubic;
- captions/cards rendered to PNG **by Chrome** (many ffmpeg builds lack
  drawtext), strict CSP, `fade=…:alpha=1`, plate `rgba(20,19,18,0.72)`;
- `process` re-zooms without re-recording (keep `frames/` + `capture.json`).

**Roadmap for screen_demo**: replace per-scene static screenshots with the CDP
screencast capture + the zoom planner + synthetic cursor. Playwright-core is
already installed; the whole path is Linux-ready.

---

## Part 2 — Cross-mode integration map

One repo often feeds several modes (user call: "they may be integrated in more
than one"). This matrix is the integration plan:

| Repo | stickman | kinetic | programmatic | screen_demo | stock | ai_image | b_roll | animations | Clip Studio | TTS/all |
|---|---|---|---|---|---|---|---|---|---|---|
| stickman-video-director | **core** (manifest, keys, heartbeat, presets) | caption gates, CRT finish | B3 vector declarative layer | — | — | — | — | draw-on lines | — | SFX 3-layer mix |
| claude-stickman-shorts | **core** (rig, walk, IK) | word timing | — | — | — | — | — | — | — | **voice hygiene** (all modes) |
| StykAnimate | channel overlays, easing | easing curves | camera clips | — | camera clips | — | — | — | — | — |
| madeindjs/stickman | bezier limbs | — | SMIL export | — | — | — | — | — | — | — |
| openshorts | — | — | — | — | — | — | punch-in | — | **core** (snapping, scoring, dedupe) | — |
| ApcH | — | ASS sizes | — | — | — | — | speaker crop | — | moment prompt | — |
| auto-editor | — | — | — | — | **pacing law** | — | **motion score** | — | speech gate | — |
| whisperX | — | word timestamps | — | — | — | — | — | — | **fallback ASR** | — |
| editly | — | — | edit-spec schema | — | **ken-burns + audio graph** | ken-burns | audio graph | — | — | — |
| kinetic-titles | — | **core** (springs, zoom, split) | outro explosions | TumbleLock | — | — | — | — | — | — |
| remotion-captions-themes | karaoke captions | **core** (theme registry) | layout engine | lower-thirds | — | — | — | — | — | — |
| capture-director | — | piecewise compiler | PNG cards, xfade | **core** (screencast, zoom, cursor) | — | — | — | — | — | — |

---

## Part 3 — Extended catalog (38 repos, all verified)

### 3a. The original quick catalog

| Repo | Strengthens | Status |
|---|---|---|
| [yt-dlp/yt-dlp](https://github.com/yt-dlp/yt-dlp) | Clip Studio + Inspiration research | ● wired in |
| [remotion-dev/remotion](https://github.com/remotion-dev/remotion) | programmatic, kinetic | ○ per-channel install |
| [motion-canvas/motion-canvas](https://github.com/motion-canvas/motion-canvas) | animations, stickman 2D | ○ TS generator anims, VO-synced |
| [ManimCommunity/manim](https://github.com/ManimCommunity/manim) | animations (math) | ○ probed in registry |
| [zulko/moviepy](https://github.com/zulko/moviepy) | programmatic | ◐ chaining ideas |
| [reactvideoeditor/remotion-templates](https://github.com/reactvideoeditor/remotion-templates) | programmatic, stock | ○ 81 templates |
| [Thqrn/ffmpeg-scripts](https://github.com/Thqrn/ffmpeg-scripts) | all (crops/reframes) | ○ recipe collection |
| [shotstack/pexels-slideshow-demo](https://github.com/shotstack/pexels-slideshow-demo) | stock | ● Pexels flow |
| [devscast/pexels](https://github.com/devscast/pexels) | stock, b_roll | ○ API client ref |
| [namuan/sticky-fig](https://github.com/namuan/sticky-fig) | stickman | ◐ comic-strip DSL |

### 3b. Auto short-video factories (topic → narrated short) — the direct competitors

Verified via a 15-project comparison + GitHub (2026-12). Useful as feature references
for the wizard, brief quality and the mode matrix — none replaces our harness
architecture (they are single-pipeline tools; we are a multi-channel studio), but each
holds one idea worth stealing:

| Repo | Stars | What it is / what we take | Status |
|---|---|---|---|
| [harry0703/MoneyPrinterTurbo](https://github.com/harry0703/MoneyPrinterTurbo) | 142k | Topic → stock-footage short with VO, subtitles, music; web UI + API. The category leader and most maintained. Take: keyword → script → footage matching pipeline shape | ◐ reference |
| [FujiwaraChoki/MoneyPrinterV2](https://github.com/FujiwaraChoki/MoneyPrinterV2) | 32.4k | Shorts automation + Twitter bot + outreach. Take: cross-posting cadence ideas | ○ |
| [ATH-MaaS/Pixelle-Video](https://github.com/ATH-MaaS/Pixelle-Video) | 30k | One AI image/video clip per sentence (Wan models). Take: per-sentence visual pairing for ai_image_slideshow | ◐ strategy |
| [FujiwaraChoki/MoneyPrinter](https://github.com/FujiwaraChoki/MoneyPrinter) | 14.2k | The original topic→Short tool | ○ historical |
| [RayVentura/ShortGPT](https://github.com/rayventura/shortgpt) | 8.2k | Framework: footage sourcing + captions + dubbing. Stale since 2025 — architecture reference only | ○ |
| [ddean2009/MoneyPrinterPlus](https://github.com/ddean2009/MoneyPrinterPlus) | 7.3k | Batch generation + auto-publish to CN platforms. Stale | ○ |
| [elebumm/RedditVideoMakerBot](https://github.com/elebumm/RedditVideoMakerBot) | 12.6k | Reddit thread → narrated video, one command. Take: "source material → script" ingestion pattern (fits our Inspiration + brief pipeline) | ◐ idea |
| [linyqh/NarratoAI](https://github.com/linyqh/NarratoAI) | 11.8k | Writes narration for an EXISTING video and edits to match. Take: the inverse of Clip Studio — analyze footage first, script second | ◐ idea |
| [alecm20/story-flicks](https://github.com/alecm20/story-flicks) | 2.6k | AI-illustrated story videos | ○ |
| [gyoridavid/short-video-maker](https://github.com/gyoridavid/short-video-maker) | 1.5k | TikTok/Reels/Shorts maker driven via MCP. Take: MCP-native control surface (we already expose an MCP server) | ◐ idea |

### 3c. Open video-generation models (prompt → footage, GPU) — the b_roll upgrade path

| Repo | Stars | Notes | Status |
|---|---|---|---|
| [Wan-Video/Wan2.2](https://github.com/Wan-Video/Wan2.2) (+Wan2.1) | 18.5k | Apache-2.0, best open quality/VRAM tradeoff today | ○ via API providers first |
| [zai-org/CogVideoX](https://github.com/zai-org/CogVideoX) | 13.2k | Apache-2.0 | ○ |
| [Tencent-Hunyuan/HunyuanVideo](https://github.com/Tencent-Hunyuan/HunyuanVideo) | 12.8k | Custom license — check before commercial use | ○ |
| [Lightricks/LTX-Video](https://github.com/Lightricks/LTX-Video) (+LTX-2) | 11.4k | Apache-2.0, fastest realtime-class | ○ |
| [Genmo/Mochi](https://github.com/genmoai/models) | 3.8k | Apache-2.0 | ○ |

### 3d. Publishing / distribution tooling

| Repo | What it does | Status |
|---|---|---|
| [dreammis/social-auto-upload](https://github.com/dreammis/social-auto-upload) | Playwright-driven one-click publish to Douyin/Bilibili/TikTok/YouTube/Kuaishou/XHS — the browser-automation approach to platform APIs | ◐ reference for our publish stage |
| [Guanpeng520/Douyin_TikTok_Download_API](https://github.com/Evil0ctal/Douyin_TikTok_Download_API) | TikTok/Douyin data extraction service | ○ research only |

**Catalog total: 12 deep + 26 quick = 38 repos.**

---

## Part 4 — Feature suggestions distilled from the research

Implementable next (each traces to a source repo above):

1. **Word-boundary snapping + silence-gated windows in Clip Studio**
   (openshorts 1.5: ±1.5 s snap, 0.35/0.45 s lead/tail; auto-editor 0.04 peak
   gate). Half done — finish the silence gate.
2. **whisperX fallback** when YouTube captions are missing (1.8).
3. **Caption theme registry** in kinetic — 13 themes, word-timed schema (1.11).
   **Partially shipped** (4 SVG themes); port karaoke clipPath + podcast pair next.
4. **Voice hygiene pass** for every mode (1.2): one-pass −16 LUFS gain, edge trims,
   no atempo/loudnorm on voices, ducking beds.
5. **Zoom planner + synthetic cursor** for screen_demo real screencast (1.12).
6. **Heartbeat engine gates** in the stickman harness QA (1.1): hook in 3 s,
   visible change ≤ 2.5 s, named continuity handoffs between shots.
7. **Inspiration (formula extraction)** — the CLONE-ANY-VIDEO workflow generalized:
   measure cadence/duration/title-patterns of a booming channel, reproduce the
   *formula* re-targeted to the user's niche (never the content). Shipped as the
   Inspiration feature.
8. **Per-frame kinetic rendering** (spring entrances, KineticZoom word carousel)
   once render budget allows (1.10).
9. **Punch-in on emphasized words** for b_roll/Clip Studio verticals (1.5).
10. **Procedural SFX WAV writer** for stickman (LCG noise + exp envelopes) so the
    free modes never depend on sound libraries (1.1).

---

*Deep analysis performed 2026-12-08 against source checkouts; all file names,
formulas and thresholds above were read out of the actual repos, not their
READMEs. Quick-catalog entries were verified at HEAD.*
