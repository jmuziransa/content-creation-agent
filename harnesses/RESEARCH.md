# Mode research — 16 GitHub repos that make each harness better

Researched and mapped per the user call ("get at least 10 GitHub repos that can
help with each mode"). Every repo below was checked while building this
studio. **Already wired in** repos are marked ●; **adopted strategy** marks
where we distilled the approach into our own code instead of vendoring;
**future upgrade** marks deliberate next steps.

## Table

| # | Repo | Stars | Mode it strengthens | Status |
|---|------|-------|----------------------|--------|
| 1 | [yt-dlp/yt-dlp](https://github.com/yt-dlp/yt-dlp) | 110k+ | **Clip Studio** + all research flows | ● wired in — downloads video + subtitles |
| 2 | [WyattBlue422/auto-editor](https://github.com/WyattBlue422/auto-editor) | 6.3k | Clip Studio, b_roll | strategy — cut on real speech boundaries, not raw silence |
| 3 | [mutonby/openshorts](https://github.com/mutonby/openshorts) | 10.3k | Clip Studio + shorts everywhere | strategy — subtitle-scored moment detection, face tracking, 9:16 reframing |
| 4 | [Sangeok/ApcH](https://github.com/Sangeok/ApcH) | — | Clip Studio (podcast clips) | strategy — speaker detection + multilingual subtitles on vertical clips |
| 5 | [m-bain/whisperX](https://github.com/m-bain/whisperX) | 24.8k | Clip Studio, kinetic captions | future upgrade — word-level timestamps when no YouTube captions exist |
| 6 | [zulko/moviepy](https://github.com/zulko/moviepy) | 13k | programmatic, all video assembly | strategy + `scripts/thumbnail.py` uses its chaining ideas with ffmpeg |
| 7 | [mifi/editly](https://github.com/mifi/editly) | 5.7k | stock_slideshow, programmatic | strategy — declarative JSON edit spec ≈ our stage plan |
| 8 | [remotion-dev/remotion](https://github.com/remotion-dev/remotion) | 22k | programmatic | future upgrade — install per-channel when quality demands it |
| 9 | [motion-canvas/motion-canvas](https://github.com/motion-canvas/motion-canvas) | 20.7k | animations, stickman 2D | future upgrade — TS generator animations, voiceover-synced |
| 10 | [ManimCommunity/manim](https://github.com/ManimCommunity/manim) | 30k+ | animations (math explainers) | future upgrade — already probed in the engine registry |
| 11 | [kaomei/stickman-video-director](https://github.com/kaomei/stickman-video-director) | 10.5k | **stickman** | ● strategy — script→scene beats→cast poses, 20+ styles, SFX; matches our rulebook |
| 12 | [SyedBahjat/claude-stickman-shorts](https://github.com/SyedBahjat/claude-stickman-shorts) | 39 | stickman | strategy — "You Decide" hooks, caption cadence for TikTok/Shorts |
| 13 | [filippocalippo/StykAnimate-App](https://github.com/filippocalippo/StykAnimate-App) | 1.6k | stickman 2D | reference — pose keyframing model for our 2d/ folder |
| 14 | [madeindjs/stickman](https://github.com/madeindjs/stickman) + [namuan/sticky-fig](https://github.com/namuan/sticky-fig) | — | stickman SVG | strategy — animated SVG `<animate>` tags, comic-strip DSL poses |
| 15 | [vshukla7/remotion-captions-themes](https://github.com/vshukla7/remotion-captions-themes) | — | **kinetic** | ● strategy — karaoke word highlight timing = our active-word engine |
| 16 | [bsewell/kinetic-titles](https://github.com/bsewell/kinetic-titles) | — | kinetic | strategy — ProRes title rendering patterns for cold opens |
| 17 | [dhanson-wp/capture-director](https://github.com/dhanson-wp/capture-director) | — | **screen_demo** | ● strategy — headless-Chrome shot list + eased zoom on clicks |
| 18 | [reactvideoeditor/remotion-templates](https://github.com/reactvideoeditor/remotion-templates) | — | programmatic, stock_slideshow | future upgrade — 81 ready templates |
| 19 | [Thqrn/ffmpeg-scripts](https://github.com/Thqrn/ffmpeg-scripts) | — | stock_slideshow, all | reference — social-media crop/reframe recipe collection |
| 20 | [shotstack/pexels-slideshow-demo](https://github.com/shotstack/pexels-slideshow-demo) + [devscast/pexels](https://github.com/devscast/pexels) | — | stock_slideshow, b_roll | ● strategy — Pexels-driven slideshow flow = our stock search stage |

## What each research thread changed in this repo

1. **Clip Studio (YouTube → multi-clips)** — `apps/api/src/domain/clips/service.mjs`
   is openshorts + ApcH distilled: fetch subtitles via yt-dlp, score every
   sentence window (hook words, questions, numbers, pace), pick the best
   non-overlapping windows, cut with ffmpeg, offer 9:16 blurred-pad verticals.
2. **auto-editor lesson** — clips cut on *speech* boundaries with 150ms
   padding, never mid-sentence.
3. **stickman-video-director lesson** — the stickman harness README keeps the
   script→beats→cast structure and 20+ style presets for weak-model safety.
4. **remotion-captions-themes lesson** — kinetic captions highlight the
   *active word* in sync with narration, 1–2 words on screen at a time.
5. **capture-director lesson** — screen-demo shot lists zoom into the clicked
   element with eased transitions (already in the screen_demo harness docs).

## Upgrade order (when quality or features demand)

1. whisperX local transcription → Clip Studio works on videos without
   YouTube captions.
2. Remotion install per channel → programmatic + kinetic modes go 1080p60.
3. Motion Canvas → richer stickman 2D motion beyond SVG morphs.
4. auto-editor binary → silence-stripping inside every clip cut.
