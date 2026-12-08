# Support repos — the research & engine library behind every harness

This branch (`support`) keeps **full source snapshots** of every repo we
researched and reuse while building the Content Creation Agent's 8 modes.
Each repo sits in its own folder — e.g. `support/MoneyPrinterTurbo/` is the
complete MoneyPrinterTurbo source at the commit listed below. Folders are
never deleted; `./update-support.sh` refreshes them to their upstream HEAD
on demand (see *Updating* below).

**Snapshot taken 2026-12-08** — 42 repos total. The research findings
(what exactly each repo contributed: schemas, formulas, thresholds) live in
[`harnesses/RESEARCH.md`](../harnesses/RESEARCH.md) on the `master` branch;
this branch carries the code itself.

## How to read this

- **Folder** — the vendored source; browse it like any local checkout.
- **Upstream @ commit** — where it came from (the exact commit + date),
  also in [`manifest.json`](manifest.json).
- **Feeds** — which of our modes/engines the repo informs:
  stickman · kinetic · programmatic · screen_demo · stock_slideshow ·
  ai_image_slideshow · b_roll · animations · Clip Studio · Inspiration ·
  TTS · publishing.
- **Status** — `● wired in` (our code uses it today) · `◐ strategy adopted`
  (we distilled the approach into our own engines) · `○ future/reference`.

## Index

| Folder | Upstream @ commit | What it is | Feeds | Status |
|---|---|---|---|---|
| [`stickman-video-director`](stickman-video-director/) | kaomei/stickman-video-director (10.5k★) @ `c1f4dc68a` (2026-12-08) | Claude-skill workflow + deterministic Node renderer (napi-canvas + sharp + ffmpeg). Engine A writes prompts for video-gen models; engine B lets an agent author a manifest and bundled scripts render the MP4. | stickman (core), kinetic, programmatic, animations, b_roll, TTS | ◐ strategy adopted → upgrade path |
| [`claude-stickman-shorts`](claude-stickman-shorts/) | SyedBahjat/claude-stickman-shorts (39★, gold) @ `2fb64aa5c` (2026-11-09) | Agent-authored stickman shorts with a CLONE-ANY-VIDEO workflow: analyze a video's structure, reproduce the formula with new content. | stickman (core: rig, walk cycle, IK), kinetic (word timing), TTS (voice hygiene for all modes) | ◐ rig math + voice hygiene adopted |
| [`StykAnimate`](StykAnimate/) | filippocalippo/StykAnimate-App (1.6k★) @ `886faaafc` (2026-11-16) | A 2D stick-figure animation studio (desktop app) with timeline, easing curves and camera moves. | stickman 2D (overlays, easing), programmatic (camera clips) | ○ schema reference |
| [`madeindjs-stickman`](madeindjs-stickman/) | madeindjs/stickman (small) @ `e2d4bae71` (2024-01-24) | A tiny library that builds stickman figures as SVG with bezier limbs and SMIL animation. | stickman (bezier limbs), programmatic (SMIL export) | ◐ bezier limbs adopted |
| [`openshorts`](openshorts/) | mutonby/openshorts (10.3k★) @ `ad33e2891` (2026-12-06) | Turn any YouTube video into Shorts: word-timed auto-cut with punch-in reframing. | Clip Studio (core), b_roll (punch-in) | ◐→upgrade (word-snapping constants ported) |
| [`ApcH`](ApcH/) | Sangeok/ApcH (small) @ `6e93c4e50` (2026-10-23) | Podcast → clips pipeline with ASS captions and speaker-aware cropping. | Clip Studio (ASS sizes, moment prompt), b_roll (speaker crop) | ◐ caption sizing + moment-prompt shape |
| [`auto-editor`](auto-editor/) | WyattBlue/auto-editor (6.3k★) @ `b60a952bc` (2026-12-08) | The reference silence/pacing analyzer: cuts dead footage automatically from any video. | Clip Studio (speech gate), stock_slideshow (pacing law), b_roll (motion score) | ◐ pacing laws adopted |
| [`whisperX`](whisperX/) | m-bain/whisperX (24.8k★) @ `8d8e43bf3` (2026-11-21) | Faster-whisper + forced alignment: the strongest open word-timestamp ASR. | Clip Studio (fallback ASR), kinetic (word timestamps) | ○ planned fallback |
| [`editly`](editly/) | mifi/editly (5.7k★) @ `dc4667405` (2025-02-20) | Declarative Node video editor (edit-spec JSON → movie): ken-burns, audio graph, transitions. | stock_slideshow (ken-burns + audio graph), b_roll, programmatic (edit-spec schema) | ◐ schemas adopted |
| [`kinetic-titles`](kinetic-titles/) | bsewell/kinetic-titles (small) @ `971628b89` (2026-03-12) | Kinetic typography engine with spring entrances, zoom carousels and split-flap counters. | kinetic (core), programmatic (outro explosions), screen_demo (TumbleLock) | ◐ constants adopted |
| [`remotion-captions-themes`](remotion-captions-themes/) | vshukla7/remotion-captions-themes (small) @ `2366e5e0b` (2026-06-23) | 13 word-timed caption themes (karaoke clipPath, podcast pair, lower-thirds) for Remotion. | kinetic (core: theme registry), programmatic (layout engine), stickman (karaoke captions) | ●◐ theme registry wired |
| [`capture-director`](capture-director/) | dhanson-wp/capture-director (small) @ `4355c7033` (2026-11-05) | Screencast director: records the screen, then compiles zooms, synthetic cursor and PNG cards with xfade. | screen_demo (core), programmatic (PNG cards, xfade) | ●◐ compiler ideas wired |
| [`yt-dlp`](yt-dlp/) | yt-dlp/yt-dlp @ `65bef5dc8` (2026-12-08) | The media downloader: video, audio, metadata and subtitles from every platform. | Clip Studio (● wired in), Inspiration (● wired in) | ● wired in |
| [`remotion`](remotion/) | remotion-dev/remotion @ `890e72828` (2026-12-08) | Programmatic video in React — the most mature code-driven video framework. | programmatic, kinetic | ○ per-channel install |
| [`motion-canvas`](motion-canvas/) | motion-canvas/motion-canvas @ `7b91435c3` (2026-07-02) | TypeScript animation generator with a live editor — math-styled motion design. | animations, stickman 2D | ○ future |
| [`manim`](manim/) | ManimCommunity/manim @ `637c86fd6` (2026-11-30) | The math-animation engine behind 3Blue1Brown videos. | animations (math) | ○ probed in registry |
| [`moviepy`](moviepy/) | zulko/moviepy @ `211e4b15f` (2026-08-26) | Python video editing as code — the classic chaining API. | programmatic | ◐ chaining ideas |
| [`remotion-templates`](remotion-templates/) | reactvideoeditor/remotion-templates @ `6209b7247` (2026-04-21) | 81 ready Remotion templates (captions, slideshows, carousels). | programmatic, stock_slideshow | ○ template bank |
| [`ffmpeg-scripts`](ffmpeg-scripts/) | Thqrn/ffmpeg-scripts @ `bddcfd039` (2023-09-09) | Battle-tested ffmpeg recipe collection (crops, reframes, vertical conversions). | all modes | ○ recipe collection |
| [`pexels-slideshow-demo`](pexels-slideshow-demo/) | shotstack/pexels-slideshow-demo @ `4382eb16d` (2022-05-09) | Minimal stock-footage slideshow demo against the Pexels API. | stock_slideshow | ● wired in |
| [`pexels`](pexels/) | devscast/pexels @ `cec383e24` (2026-10-21) | A clean PHP Pexels API client. | stock_slideshow, b_roll | ○ API client reference |
| [`sticky-fig`](sticky-fig/) | namuan/sticky-fig @ `d01d2d728` (2026-05-19) | Comic-strip DSL: describe panels, get an illustrated comic strip. | stickman | ◐ comic-strip DSL |
| [`MoneyPrinterTurbo`](MoneyPrinterTurbo/) | harry0703/MoneyPrinterTurbo (142k★) @ `eebdcbc7e` (2026-12-08) | Topic → fully narrated stock-footage short with subtitles and music; web UI + API. The category leader and the most maintained. | stock_slideshow, b_roll, TTS (pipeline shape reference) | ◐ reference (added by user) |
| [`MoneyPrinterV2`](MoneyPrinterV2/) | FujiwaraChoki/MoneyPrinterV2 (32.4k★) @ `a734fa924` (2026-09-16) | Shorts automation + Twitter bot + outreach automation. | publishing (cross-posting cadence) | ○ |
| [`Pixelle-Video`](Pixelle-Video/) | ATH-MaaS/Pixelle-Video (30k★) @ `848b054e4` (2026-06-14) | One AI image/video clip per sentence, rendered with Wan models. | ai_image_slideshow (per-sentence pairing) | ◐ strategy adopted |
| [`MoneyPrinter`](MoneyPrinter/) | FujiwaraChoki/MoneyPrinter (14.2k★) @ `2a7c6bc6e` (2026-03-26) | The original topic→Short tool this whole category started from. | — | ○ historical |
| [`ShortGPT`](ShortGPT/) | rayventura/shortgpt (8.2k★) @ `3df4e0f7a` (2025-02-10) | Framework: footage sourcing + captions + dubbing pipelines. Stale since 2025. | b_roll, kinetic (architecture reference) | ○ |
| [`MoneyPrinterPlus`](MoneyPrinterPlus/) | ddean2009/MoneyPrinterPlus (7.3k★) @ `d2c6f3977` (2025-03-07) | Batch generation + auto-publish to Chinese platforms. Stale. | publishing (batch + CN platforms) | ○ |
| [`RedditVideoMakerBot`](RedditVideoMakerBot/) | elebumm/RedditVideoMakerBot (12.6k★) @ `569f25098` (2026-03-17) | Reddit thread → narrated video, one command. | Inspiration (source-material ingestion) | ◐ idea |
| [`NarratoAI`](NarratoAI/) | linyqh/NarratoAI (11.8k★) @ `29a11b6cd` (2026-10-25) | Writes narration for an EXISTING video, then edits the footage to match. | Clip Studio (inverse flow) | ◐ idea |
| [`story-flicks`](story-flicks/) | alecm20/story-flicks (2.6k★) @ `4f2083801` (2025-03-12) | AI-illustrated story videos (image per beat, narrated). | ai_image_slideshow | ○ |
| [`short-video-maker`](short-video-maker/) | gyoridavid/short-video-maker (1.5k★) @ `42b6ab023` (2026-12-01) | TikTok/Reels/Shorts maker driven via MCP. | MCP control surface | ◐ idea |
| [`Wan2.2`](Wan2.2/) | Wan-Video/Wan2.2 (18.5k★) @ `1ea34ff48` (2026-09-21) | Apache-2.0 open video generation — the best open quality/VRAM trade-off today. | b_roll (footage generation) | ○ via API providers first |
| [`CogVideoX`](CogVideoX/) | zai-org/CogVideo (13.2k★, formerly CogVideoX) @ `7a1af7154` (2025-11-04) | Apache-2.0 open video generation. | b_roll (footage generation) | ○ |
| [`HunyuanVideo`](HunyuanVideo/) | Tencent-Hunyuan/HunyuanVideo (12.8k★) @ `4eda9cb44` (2026-10-08) | High-quality open video generation (custom license — check before commercial use). | b_roll (footage generation) | ○ |
| [`LTX-Video`](LTX-Video/) | Lightricks/LTX-Video (11.4k★) @ `50f0aef12` (2026-11-02) | Apache-2.0, fastest realtime-class open video generation. | b_roll (footage generation) | ○ |
| [`open-sora`](open-sora/) | hpcaitech/Open-Sora (~25k★) @ `7ad6a96a1` (2026-04-09) | Apache-2.0 open video generation (replaces Genmo/Mochi — genmoai/models was removed upstream). | b_roll (footage generation) | ○ |
| [`social-auto-upload`](social-auto-upload/) | dreammis/social-auto-upload @ `ea113097b` (2026-11-27) | Playwright-driven one-click publish to Douyin/Bilibili/TikTok/YouTube/Kuaishou/XHS. | publishing (browser-automation approach) | ◐ reference for our publish stage |
| [`Douyin_TikTok_Download_API`](Douyin_TikTok_Download_API/) | Evil0ctal/Douyin_TikTok_Download_API @ `f8333fe68` (2026-12-05) | TikTok/Douyin data extraction service. | Clip Studio (non-YouTube sources) | ○ research only |
| [`AI-Youtube-Shorts-Generator`](AI-Youtube-Shorts-Generator/) | Anil-matcha/AI-Youtube-Shorts-Generator @ `0a34d0ef9` (2026-12-08) | AI YouTube Shorts generator — script, voiceover and visuals assembled into a short automatically. | stock_slideshow, ai_image_slideshow (pipeline comparison) | added by user — reference |
| [`whisper`](whisper/) | openai/whisper @ `86098128c` (2026-08-31) | The foundation ASR model whisperX builds on. | Clip Studio, Inspiration (ASR fallback) | ○ foundation reference |
| [`coqui-tts`](coqui-tts/) | coqui-ai/TTS @ `dbf1a08a0` (2024-02-10) | The leading fully-open TTS toolkit (MIT core; some model checkpoints carry their own licenses). | TTS (open voice fallback) | ○ fallback reference |

## Category notes

### Deep research — stickman cluster

- **stickman-video-director** — Manifest v1 scene schema (shots→layers, declarative SVG paths, pivot/depth≤8); keyState(l,t) smoothstep per-property keys; heartbeat QA gates (hook ≤3s, visible change ≤2.5s); procedural 3-layer SFX mix.
- **claude-stickman-shorts** — Walk-cycle rig math; word-level caption timing; one-pass −16 LUFS voice hygiene (edge trims, no atempo/loudnorm on voices). Its clone-any-video idea became our Inspiration feature.
- **StykAnimate** — Easing-curve catalog and camera-clip schemas for the stickman 2D kit.
- **madeindjs-stickman** — Bezier limb construction ported into the stickman 2D engine.

### Deep research — clip cluster

- **openshorts** — ±1.5 s word-boundary snap, 0.35/0.45 s lead/tail pads, scoring + dedupe constants — ported into Clip Studio; silence gate still to finish.
- **ApcH** — ASS caption size ladder and the 'moment prompt' (ask the model for the strongest moment, then cut around it).
- **auto-editor** — 0.04 peak gate for speech detection, motion-score ranking for clip selection — our pacing engine's thresholds come from here.
- **whisperX** — Falls in when YouTube captions are missing (RESEARCH.md item 1.8). Word timestamps feed karaoke captions.

### Deep research — kinetic/screen cluster

- **editly** — The ken-burns generator and the audio-graph (layered music bed) schemas mirror editly's.
- **kinetic-titles** — Spring/overshoot constants, KineticZoom word carousel, TumbleLock numbers — ported into the kinetic engine.
- **remotion-captions-themes** — 4 SVG themes shipped in our kinetic engine; karaoke clipPath + podcast pair are the next ports.
- **capture-director** — Zoom planner + synthetic-cursor renderer shape our screen_demo engine's roadmap (RESEARCH.md item 5).

### Core catalog

- **yt-dlp** — Both Clip Studio (video + subtitle import) and Inspiration (channel metadata analysis) spawn yt-dlp today.
- **remotion** — Optional render engine for the programmatic mode; our SVG engines borrow its composition model.
- **motion-canvas** — TS generator animations, VO-synced scenes for the animations mode.
- **manim** — The animations mode probes for a manim install and generates scenes when present.
- **moviepy** — Its clip-chaining model informed the programmatic mode's edit spec.
- **remotion-templates** — Template bank to port layouts from.
- **ffmpeg-scripts** — Crop/reframe recipes for the vertical-conversion layer.
- **pexels-slideshow-demo** — Our stock sourcing flow is modeled directly on this demo.
- **pexels** — Endpoint coverage reference for the stock client.
- **sticky-fig** — Its panel DSL inspired the stickman storyboard schema.

### Auto short-video factories

- **MoneyPrinterTurbo** — Keyword → script → footage-matching pipeline shape; the model our stock_slideshow wizard improves on.
- **MoneyPrinterV2** — Cross-posting cadence ideas for our publish stage.
- **Pixelle-Video** — Per-sentence visual pairing — the exact upgrade for ai_image_slideshow.
- **MoneyPrinter** — Kept for lineage/reference.
- **ShortGPT** — Architecture reference only (stale).
- **MoneyPrinterPlus** — CN-platform publish matrix reference.
- **RedditVideoMakerBot** — The 'source material → script' ingestion pattern behind our Inspiration briefs.
- **NarratoAI** — The inverse of Clip Studio: analyze footage first, script second — a planned mode extension.
- **story-flicks** — Story-beat → image flow reference.
- **short-video-maker** — MCP-native control — we already expose an MCP server; this informs its video surface.

### Open video-generation models

- **Wan2.2** — The b_roll mode's upgrade path (RESEARCH.md 3c).
- **CogVideoX** — Alternative generation backend.
- **HunyuanVideo** — License caveat noted in RESEARCH.md 3c.
- **LTX-Video** — Speed-oriented alternative.
- **open-sora** — Community video-gen effort; stands in for Mochi after its repo vanished.

### Publishing / distribution

- **social-auto-upload** — The publish stage's browser-automation playbook.
- **Douyin_TikTok_Download_API** — For a future Douyin/TikTok import in Clip Studio.

### User additions

- **AI-Youtube-Shorts-Generator** — Comparison point for our wizard pipeline.

### Agent additions

- **whisper** — Agent pick: the base for the whisperX fallback path.
- **coqui-tts** — Agent pick: open-voice fallback when cloud TTS is unavailable.

## Updating

Run [`update-support.sh`](update-support.sh) to refresh any subset of the
folders to their upstream HEAD (it clones the latest tip, replaces the
folder's contents and records the new commit in `manifest.json`):

```bash
./update-support.sh                 # refresh everything
./update-support.sh MoneyPrinterTurbo   # refresh one repo
```

Folders are never auto-deleted; anything you upload to this branch outside
these folders (e.g. `support/uploads/`) is never touched by the updater.

## Non-repo resources we rely on

- [Pexels API](https://www.pexels.com/api/) — stock footage/photos (stock_slideshow, b_roll).
- [ffmpeg / ffprobe](https://ffmpeg.org/documentation.html) — every render path.
- [SVG 1.1 spec](https://www.w3.org/TR/SVG11/) + SMIL — the stickman/kinetic engines' vector core.
- [Cloudflare Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare-tunnels/) — public preview links.
- [ASS subtitle format](https://github.com/libass/libass) — captions interop (ApcH reference).

## Licenses

Every folder keeps its upstream `LICENSE` file. Notable restrictions:
`HunyuanVideo` (custom, non-commercial for some checkpoints), `Douyin_TikTok_Download_API` (user-education purpose),
`coqui-tts` (MIT core, some model checkpoints have own licenses),
`StykAnimate` (check its repo license file), `manim` (MIT).
Everything vendored here is used as reference/source for our own original engines;
check a folder's LICENSE before reusing its code directly.

