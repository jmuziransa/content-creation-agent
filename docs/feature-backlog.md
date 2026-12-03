# YouTube Automation Agent — Expanded Feature Backlog (Deep Research Edition, v2)

> Detailed product & engineering backlog for `youtube-automation-agent`.  
> Built on top of the existing pipeline (Research → Plan → Script → Produce → Review → Publish → Repurpose → Localize → Distribute → Learn → Engage).  
> Core principles preserved: self-hosted, human approval gates, real media only, fail-closed, no simulated publishing.  
>  
> **v2 additions**: Agent workflow orchestration layer, expanded MCP tool surface, programmatic video engine selection matrix, voice-cloning compliance guardrails, algorithmic seamless-loop detection, AI disclosure automation, operational observability, cost telemetry + hard budget enforcement, and deeper “scene-as-code” infrastructure across chapters.

> **Implementation status (2026-12-03):** The P0/P1/P2 backend backbone of this backlog is implemented and tested:
> visual mode spectrum with fallback chains and $0-mode resolution (`utils/visual-mode-service.js`),
> scene-as-code engine registry with hardware probe, determinism gate, compile/render + frame cache and a built-in $0 stickman/kinetic engine (`utils/engine-registry.js`),
> cost guardrails with per-call hard intercepts and $0 runtime enforcement (`utils/cost-guardrail-service.js`),
> brand kits with versioning + production snapshots (`utils/brand-kit-service.js`),
> voice-cloning consent ledger with scope checks and revocation (`utils/voice-consent-service.js`),
> YouTube-2026 AI disclosure automation with logged overrides (`utils/ai-disclosure-service.js`),
> pluggable distribution adapters with draft|schedule|publish permissions (`utils/distribution-service.js`),
> loop seam scoring, retention heatmaps and format intelligence (`utils/quality-insights-service.js`),
> channel templates + batch production (`utils/production-templates-service.js`),
> observability with per-engine health aggregation (`utils/observability-service.js`),
> ~35 new API routes, 18 new MCP tools (29 total), 4 new channel recipes, golden sample generator (`npm run samples`),
> and an 17-test suite in `utils/feature-backlog-tests.js` (all passing).
>
> **Session 2 (2026-12-03) adds:** the scene sandbox boundary (agent scene code compiles/renders in a forked child process with timeouts and scoped env — never inside the API process),
> transcription read-back (word-level narration verification with an honest not_configured state),
> the trend → recipe + visual mode matcher (local archetype keyword matching with reasoning),
> the music & SFX mood library (license-safe catalog, ducking profiles, per-scene SFX presets),
> scheduling policy (best-hour slots, pillar cadence guardrails, evergreen queue, render-window reservation with publish-time recomputation),
> the first-24h post-publish monitor (graceful with empty/restricted analytics),
> 18 new API routes and 7 new MCP tools (35 total),
> two full dashboard views — **Production modes** (mode spectrum grid, engine registry, hardware probe, template gallery, trend matcher, music moods) and **Guardrails** (cost budgets with live bars, brand kits, voice consent ledger, distribution drafts, scheduling actions) —
> plus review-dialog enrichment (AI disclosure panel with override, retention heatmap bars, cost/time breakdown, read-back check, distribution draft) and per-production visual-mode chips in the pipeline list.
> The full backlog text below is kept verbatim as the roadmap; treat unchecked details as future work.
---

## 0. Faceless Channel Types & Visual Backend Options (Expanded)

Not every faceless channel needs (or can afford) a video language model / generative video provider. Many of the highest-performing formats in 2026 deliberately avoid heavy generative video. The system must support multiple visual production modes and let the user choose (or auto-select) the right backend per recipe / channel / production.

### 0.1 Supported Faceless Archetypes (Full Spectrum)

| Archetype | Typical Content | Primary Visual Source | Needs Generative Video Model? | Recommended Default Backend | Cost Profile | Notes |
|-----------|-----------------|-----------------------|-------------------------------|-----------------------------|--------------|-------|
| **Stock + Motion** | History, true crime, unexplained, top-10s, sleep stories, motivation | Pexels / Pixabay / Wikimedia + Ken Burns / slow zooms / pans | No | Local slideshow (Playwright + FFmpeg) | Free / very low | Still the workhorse for long-form |
| **AI Image Slideshow** | Mythology, philosophy, science explainers, "did you know", listicles | Generated stills (Gemini / GPT Image / local) per scene | No | AI images + Ken Burns / simple transitions | Low–medium | High consistency possible with style locking |
| **Hybrid Stock + AI** | Tech digests, GitHub explainers, product roundups | Mix of stock B-roll + generated key visuals | Rarely | Stock primary + AI for hero scenes | Low | Best balance for most educational channels |
| **AI Video Clips** | Storytime, cinematic history, high-retention Shorts, "what if" | Short generative clips (Seedance, Kling, Wan, Gemini Omni, MiniMax) | Yes | Generative video + fallback to slideshow | Medium–high | Opt-in only; hard spend caps required |
| **Motion Graphics / Kinetic** | Quotes, quizzes, listicles, "facts in 60s", text-heavy Shorts | Text animations, lower-thirds, progress bars, Lottie/SVG, code-driven motion | No | Remotion / HyperFrames / FFmpeg kinetic | Low | Extremely scalable |
| **Screen / Software Demo** | GitHub repo explainers, tool walkthroughs, coding tutorials, finance dashboards | Screen recordings + overlays + zoom + cursor highlights | No | Playwright capture or user-provided clips + assembly | Free–low | Already partially supported via existing recipes |
| **Stickman / 2D / 2.5D Animated Explainer** | Ancient humans, history explainers, psychology, science, "how it works", paint-style or bean-head characters | Procedural stick figures, SVG rigs, code-drawn characters + optional 3D Blender backgrounds | **No** (can be 100% code) | Code engine (MoviePy + procedural / Blender + cutouts / SVG+GSAP / Manim-style) | Free – low | One of the hottest formats in 2026; many top channels use pure code or hybrid code+AI stills |
| **Satisfying / Oddly Satisfying / Process / Timelapse** | Cleaning, restoration, epoxy, woodworking, construction, ASMR-adjacent visuals, looping ambient | Long continuous or looped footage, slow transformations, no strong narrative | No | Stock process footage + slow motion / loops + minimal text overlays, or generative loops | Free – medium | Viewers stay for the visual occupation, not the story. High watch-time potential |
| **Ambient / Lo-fi / Sleep / Study** | Rain, fireplace, nature loops, lo-fi girl style, meditation | Long seamless loops, static or very slow camera | No | Looping video + audio beds | Free | Monetizes via long watch sessions |
| **Avatar / Synthetic Host** (optional) | Explainer channels that want a consistent "face" | Talking-head or animated avatar | Sometimes | Local or cloud talking-head pipeline | Medium–high | Higher policy risk; keep optional |
| **Programmatic / Code-First Scenes** | Math explainers, algorithm visualizations, data stories, pure motion design | Scenes written as actual code (Python/TS/JS) and rendered | No | Manim, Remotion, HyperFrames, Motion Canvas/Revideo, Blender Python, MoviePy compositing | Free | Scenes are source-controlled, reproducible, and perfect for agent-driven generation |
| **Paper-to-Explainer / Research Digest** (v2) | Paper walkthroughs, technical concept explainers, 3Blue1Brown-style math animation | Manim / Motion Canvas / Blender programmatic animation + local TTS | No | Claude Code skill style pipeline + Manim / ManimGX + Kokoro | $0 (local) | Mature agent skill pipelines already exist in 2026: research source → write narration → choose fastest framework by hardware → local voice → word-aligned animation |

### 0.2 Visual Backend Configuration (Expanded)

Every recipe and every channel should expose a clear **Visual Mode** setting that covers the full spectrum above:

```yaml
visual_mode:
  primary: 
    - "stock_slideshow"
    - "ai_image_slideshow"
    - "hybrid"
    - "ai_video"
    - "kinetic"
    - "screen_demo"
    - "stickman_code"
    - "stickman_hybrid"        # code characters + AI or Blender backgrounds
    - "satisfying_process"
    - "ambient_loop"
    - "programmatic"           # Manim / Remotion / HyperFrames first-class
    - "paper_explainer"        # v2
  fallback: "stock_slideshow"          # always available, free
  generative_video:
    enabled: false                     # opt-in only
    providers: ["seedance", "kling", "wan", "gemini-omni", "minimax"]
    max_paid_seconds_per_video: 15     # hard cap
    prefer_local_first: true
  image_provider: "gemini" | "openai" | "pexels" | "pixabay" | "local" | "none"
  motion_engine: 
    - "kenburns"
    - "remotion"
    - "hyperframes"
    - "ffmpeg-kinetic"
    - "moviepy"
    - "blender"
    - "manim"
    - "svg_gsap"
  code_engine:                         # for stickman & programmatic
    enabled: true
    language: "python" | "typescript" | "javascript"
    language_runtime_policy: "auto"    # choose Python / TS by scene complexity
    determinism_required: true         # hard requirement for agent-generated scenes
    sandbox: "subprocess" | "container" | "none"
    frame_cache_dir: ".cache/frames"
    compiled_scene_dir: "productions/{id}/scenes/"
    tools: ["moviepy", "blender", "manim", "remotion", "hyperframes", "pygame"]
    character_rig: "procedural_fk" | "svg_layered" | "2.5d_cutout"
  programmatic_renderer_preference:    # fine-grained choice when primary includes programmatic
    math_animation: "manim_community"  # CPU-friendly; preferred for formulas
    math_animation_gpu: "manimgx"      # use when GPU is available
    diagrams_charts: "remotion"        # fast on CPU
    data_driven_ui: "remotion"
    html_gsap: "hyperframes"
    timeline_editing_products: "motion_canvas"
    embeddable_render_engine: "revideo"  # MIT, good for embedding
    realistic_3d_shot: "blender_eevee"
  brand_kit_id: "history-dark-cinematic"
  satisfying_mode:
    loopable: true
    narrative_weight: "none" | "light" | "full"
    text_overlay_density: "minimal"
  voice_cloning:
    enabled: false
    consent_ledger_required: true      # mandatory consent ledger
    watermark_required: true           # detectable watermark on output audio
    max_reference_audio_seconds: 180
    revocation_supported: true
  ai_disclosure:
    auto_suggest: true                 # auto-suggest based on visual mode
    photorealistic_threshold: "meaningfully_altered"  # aligns with YouTube 2026 policy
```

**Key design rules (updated):**

- Generative video is **never** the default. It is an explicit opt-in with spend caps.
- Stickman, satisfying, ambient, and pure programmatic modes should be able to run at **$0** after setup.
- Scenes can be authored as real code (Python/TS) so agents can write, version, and repair them.
- Every production must still produce a real MP4 even if all paid providers fail.
- The Review stage shows which backend was used, estimated cost, and whether the output is loopable / narrative-light.
- Recipes ship with sensible defaults (e.g. `faceless-history` → hybrid or stock, `stickman-explainer` → code engine, `satisfying-process` → process footage + minimal text).

**v2 additional design rules:**

- **Programmatic renderers must support hardware-aware selection.** Before rendering, detect CPU/GPU. If the preferred framework cannot run on the current hardware, explicitly tell the user the options instead of silently degrading to a broken path.
- **Code scenes must be deterministically reproducible.** Remotion treats each frame as a pure function of frame number. HyperFrames forbids `Date.now()`, `requestAnimationFrame`, and unseeded `Math.random()`. The same input must always produce the same output. Agent-generated scenes that contain non-deterministic calls must be rejected at compile time with a clear report.
- **Voice cloning must be accompanied by a consent ledger and watermarking.** In 2026 production systems, consent is modeled as data (not a checkbox): every clone creates a consent record linking contract, reference recording, scope flags, and active status. Downstream systems read that ledger. Output audio should support watermarking/detection, and consent must be revocable.
- **AI disclosure should be decided by content type, not by a blunt “used AI” flag.** After YouTube’s May 2026 update, disclosure is required only for content that is significantly altered or generated **and** photorealistic. Animation, fantasy scenes, and light aesthetic edits do not require the pre-upload disclosure label (though a note in the description is still good practice). Stickman / programmatic / kinetic modes default to no forced disclosure; avatar / ai_video / photorealistic ai_image_slideshow modes should auto-suggest disclosure.

### 0.3 Code-Driven & Stickman Production Stack (First-Class Support)

Research shows many of the strongest stickman and explainer channels in 2026 are built with:

- **Procedural 2D**: SVG + Forward Kinematics rigs, GSAP continuous motion, layered cutouts.
- **2.5D hybrid**: 2D character cutouts composited into simple Blender 3D worlds (EEVEE), often driven by Python scripts.
- **Pure code**: MoviePy for assembly + effects, Manim for explanatory motion, Remotion / HyperFrames / Motion Canvas for full programmatic video.
- **Agent-friendly**: Scenes written as code so Claude / local models can generate, edit, and re-render them deterministically.

The agent should treat “scene as code” as a first-class citizen alongside image prompts and video clips.

#### Programmatic Video Engine Selection Matrix (v2 – Engineering Decision Table)

In 2026 the available tools have clear division of labor. The system should not expose only a single `motion_engine` enum; recipe authors and agents should choose the best engine by scene type:

| Engine | Language | How frames are produced | License / Cost | Agent tooling maturity | Best for | Main limitation |
|--------|----------|--------------------------|----------------|------------------------|----------|-----------------|
| **Remotion** | React / TSX | Component is a function of frame number | Free ≤ 3 people; company license from ~$100/mo | Agent skills + MCP (Remocn offers 900+ MIT components) | Charts, code, text, static formulas; fast on CPU | Requires React mental model |
| **HyperFrames** | HTML + CSS + JS (GSAP, CSS, Lottie, Three.js) | Headless Chrome seeks frame-by-frame and screenshots | Apache 2.0; no per-render fee | Strong agent skills + Claude Code plugin + llms.txt | Agent-native HTML-to-video; one HTML file = one composition | Smaller React ecosystem; 3D limited without Three.js |
| **Motion Canvas** | TypeScript generator + visual editor | Editor plays and saves every frame | MIT, free | No built-in agent tools | Technical explainers synced to voice, complex timelines needing visual preview | No built-in component library |
| **Revideo** | TypeScript (Motion Canvas fork) | `renderVideo()` to file | MIT, free | Limited MCP/skill | Embeddable MIT render engine; headless + audio + library-first API | Smaller ecosystem |
| **Manim Community / ManimGX** | Python | Programmatic math animation | Free / open source | Claude Code skills already exist | Formula transforms, algorithm visualization, 3Blue1Brown style | 3D slow on CPU |
| **Blender + EEVEE** | Python API | Realistic / stylized 3D | Free | Scriptable | Shots that need to “look real”; 2.5D characters in 3D environments | GPU dependent; render time measured in minutes |
| **MoviePy** | Python | Editing, compositing, titles | Free | Directly callable by agents | Final assembly, simple effects, titles | Not a motion-design engine |

**Agent decision rules (v2):**

1. Math / algorithm explanation → Manim (CPU-friendly); with GPU and 3D math needs → ManimGX.
2. Charts, code highlighting, data-driven UI → Remotion.
3. Agent generates HTML/CSS animation from natural language → HyperFrames (single file, seekable, deterministic).
4. Recipe needs an embeddable TypeScript pipeline under MIT → Revideo.
5. Realistic 3D shot or 2.5D character inside a 3D environment → Blender EEVEE.
6. Final assembly and subtitle burn-in → FFmpeg / MoviePy.

This matrix should sit under the `code_engine` configuration as a lookup table and be visible in the Review Console “Code scene inspector” (which engine was chosen and why).

---

## 1. Highest-Impact / Near-Term Wins (Deepened)

### 1.1 Verified Demo Mode + Golden Sample Outputs
**Goal:** Eliminate the “no verified demo video” launch blocker.

**Details:**
- On first run (or via `npm run demo --generate-samples`), the system produces 2–3 complete, real MP4s from the shipped recipes:
  - One long-form (e.g. faceless-history, ~3–5 min)
  - Three vertical Shorts cut from it
  - Optionally one stickman-style short and one satisfying/process short to demonstrate the new modes
- Samples are stored in a `samples/` directory and referenced in the dashboard and README.
- Demo mode uses only free/local providers so anyone can reproduce the outputs.
- Dashboard has a “Play Sample Output” section that loads the golden files.
- CI can re-generate samples on demand and fail if quality checks regress.
- Include a pure code-generated stickman sample so users see that generative video models are optional.

**Acceptance criteria:**
- A brand-new install can produce a real, viewable MP4 in < 10 minutes with zero paid keys.
- README and Mintlify docs embed or link the sample videos.
- At least one sample demonstrates a non-narrative or low-narrative format.

**v2 additions:**
- Demo must cover at least two different programmatic paths (e.g. one Manim + Kokoro math explainer on CPU, one stickman_code sample with Remotion or MoviePy).
- Each sample should ship with a reproducible manifest recording engine, version, hardware assumptions, and render time (so CI regressions can be pinned to a specific engine).
- Demo mode must enforce “$0 mode” validation: any paid API call during demo must fail loudly instead of silently falling back.

### 1.2 Remotion / HyperFrames / Motion Canvas Upgrade Path
**Goal:** Dramatically raise visual quality for captions, transitions, and branded elements without forcing everyone onto expensive generative video.

**Details:**
- Keep the current Playwright + Ken Burns + FFmpeg path as the free default.
- Add optional high-quality renderers selectable per recipe or production:
  - **Remotion** (React) – excellent for data-driven and UI-like motion
  - **HyperFrames** (HTML + GSAP) – agent-friendly, one-file compositions
  - **Motion Canvas / Revideo** – precise vector animation + voice sync
  - **MoviePy** – Python compositing, effects, titles (already popular in stickman pipelines)
- Capabilities unlocked:
  - True kinetic captions (word-by-word, bounce, karaoke, highlight)
  - Smooth camera moves, parallax, progressive reveals
  - Consistent lower-thirds, progress bars, chapter markers
  - Logo stingers and brand intro/outro
  - Easy A/B of motion styles
  - Deterministic, source-controlled scenes
- Fallback chain: chosen code engine → FFmpeg kinetic → classic Ken Burns.
- Provide pre-built compositions that match the shipped recipes and the new stickman / satisfying modes.

**v2 additions:**
- HyperFrames should be the default HTML path for agent-generated scenes (single-file composition, Apache 2.0, no per-render fee).
- Remotion path should be paired with the Remocn component registry (large set of MIT components + agent skill + free MCP server) to reduce the work agents must do from scratch.
- Motion Canvas / Revideo should be reserved for “editor-like product” scenarios that need browser timeline preview or an embeddable MIT engine.
- Determinism checks must be built into the pre-render step. For agent-generated HyperFrames compositions, statically scan for `Date.now`, `requestAnimationFrame`, and unseeded `Math.random`; reject and return fix suggestions.

### 1.3 External Distribution Integrations (Postiz / Typefully / Buffer / native)
**Goal:** Close the loop so approved videos actually leave the machine.

**Details:**
- After final approval, the Export Pack (video + captions + platform-specific copy + thumbnail) can be pushed with one click or automatically.
- Priority targets: TikTok, Instagram Reels, YouTube Shorts (already covered), X, LinkedIn, Facebook Reels.
- Support both official APIs and intermediate schedulers (Postiz, Typefully, Buffer).
- Human still has to approve the final cross-post (or can set “auto-post after YouTube approval” with a delay).
- Track which platforms each production was sent to and surface performance later in the learning loop.
- For satisfying / ambient content, support “loop-friendly” metadata and longer runtime packaging.

**v2 additions:**
- Distribution backends must be pluggable adapters exposing a unified `DistributionTarget` interface. Postiz currently covers 30+ networks and ships MCP + API/CLI (self-hostable); it is a strong default multi-network base but must not be hard-coded as a core dependency.
- Buffer is a good free-tier / low-account-count fallback.
- Typefully is the natural adapter for X / LinkedIn text-first packs (threads, carousels).
- Agents must **not** hold “publish now” credentials by default. Expose three permission levels: `draft` | `schedule` | `publish`. Default agent mode should be “create draft → human approves → schedule”.

### 1.4 Thumbnail + Title A/B Studio with Real CTR Feedback
**Goal:** Turn the existing learning engine into a closed-loop experiment system.

**Details:**
- From any production, generate 3–5 thumbnail variants + matching title variants.
- Schedule them as controlled experiments (YouTube’s native A/B or sequential).
- After 24 h / 7 d pull real CTR, average view duration, and traffic sources.
- Surface clear winner recommendations and feed the winning patterns back into the thumbnail + title generators.
- Dashboard view: “Active Experiments” and “Learned Patterns”.
- Special handling for stickman and satisfying formats (different thumbnail language: character pose vs process climax).

**v2 additions:**
- Prefer YouTube native concurrent A/B testing; fall back to sequential only when native is unavailable, and clearly label the method in reports.
- Winner decision should be driven by **watch-time share**, not pure CTR. High CTR with falling watch time must not auto-win.
- Thumbnail generation must pass Brand Kit pre-checks (fonts, palette, logo safe zones, text density) before entering A/B.
- A/B experiments should also support the **visual mode** dimension (same script rendered as stickman_code vs ai_image_slideshow, compared on scene-level retention).

---

## 2. Production & Quality Features (Deepened)

### 2.1 Scene-Level Repair Loop
- After the first full render, run automated checks:
  - Black frames / near-black
  - Low contrast text
  - Caption overflow or collision
  - Audio clipping / silence gaps
  - Abrupt cuts
  - Character consistency (for stickman)
  - Loop seam quality (for ambient / satisfying)
- Present a scene-by-scene repair UI: “Regenerate this scene only”, “Swap visual”, “Re-time captions”, “Re-narrate”, “Edit scene code”.
- Only the changed scenes are re-rendered and the final MP4 is reassembled.
- Critical for long videos and for keeping generative-video spend low.
- For code-driven scenes, the repair can be a code edit + re-render.

**v2 additional checks:**
- Determinism violation check (code scenes): reject scenes containing non-deterministic calls.
- Hardware mismatch check: if a scene selected ManimGX but no GPU is present, or Blender EEVEE with insufficient VRAM, report before rendering and suggest alternatives.
- TTS read-back validation: transcribe the generated narration with faster-whisper, flag mispronunciations, and produce word-level timestamps for animation alignment and captions.
- Loop seam MAE check: for ambient / satisfying modes, compare last frame vs first frame pixel difference; mark “loop quality failed” when above threshold.

**v2 additional repair actions:**
- “Switch render engine and re-render this scene only”.
- “Recompile and diff scene code” (keep repair history so the system can learn recurring fix patterns).

### 2.2 Brand Kit Enforcement
- Per-channel (or per-recipe) Brand Kit containing:
  - Color palette, fonts, logo assets, safe zones
  - Caption style presets
  - Preferred music mood / energy
  - Visual style tags (“dark cinematic”, “clean tech”, “playful quiz”, “stickman classic”, “satisfying clean”)
  - Character bible for stickman channels (proportions, expressions, palette)
- Every generated image, video clip, code scene, and caption pass is validated against the Brand Kit before it reaches Review.
- Review stage shows “Brand compliance: 94 %” with specific violations.

**v2 additions:**
- Support both a post-generation programmatic checker **and** generation-time constraints (inject brand tokens into prompts / scene templates).
- Optional read-only sync from an external Brand Kit source (e.g. Canva) without making it a runtime dependency.
- Brand Kit versioning: old productions keep a snapshot of the Brand Kit they were approved under; Review Console shows which version was used.

### 2.3 Voice Consistency & Optional Cloning
- Save preferred TTS voice + style parameters per channel / recipe.
- Support local voices (Kokoro, Piper, Edge-TTS) and cloud (ElevenLabs, OpenAI, Gemini).
- Optional one-time voice cloning flow (upload 1–3 min of clean audio → create a reusable voice ID).
- All future narrations for that channel default to the cloned / preferred voice unless overridden.
- For satisfying / ambient channels, support “no voice” or very sparse voice modes.

**v2 – Voice cloning compliance & engineering guardrails:**
- Consent Ledger is mandatory. Every clone creates a structured record: voice ID, contract reference, reference recording hash, scope (channels / content types), active status, revocation procedure. Downstream TTS calls read the ledger; unauthorized voice IDs are rejected.
- Watermarking / detection on cloned audio so provenance can be proven when needed.
- Cloning is a separate capability path, not mixed into the generic TTS plugin. Interfaces must declare `supports_cloning: false` for engines that cannot clone (Kokoro, Piper, etc.).

### 2.4 Music & SFX Library with Intelligent Ducking
- Curated, license-safe music and SFX packs (or user-supplied folders).
- Automatic loudness normalization and ducking against the narration track.
- Mood matching: the script / recipe can request “tense underscore”, “curious ambient”, “upbeat reveal”, “satisfying ASMR bed”, etc.
- Option to mute music entirely for sleep / meditation style channels.
- Per-scene SFX triggers (especially powerful for stickman and process videos).

### 2.5 Retention Heatmap Preview (Pre-Publish)
- Before the human approves publish, the system estimates likely drop-off points using:
  - Historical scene-type performance
  - Hook strength score
  - Pacing analysis of the current script
  - For satisfying content: visual complexity / transformation progress
- Visual timeline heatmap in the Review Studio.
- Suggestions: “Consider shortening the setup between 0:18–0:35” or “This process section is strong — extend the satisfying peak”.

### 2.6 Code Scene Authoring & Versioning
- Scenes can be stored as real source files (`.py`, `.tsx`, `.js`).
- Agent can propose, edit, and re-render code scenes.
- Git-friendly: scene code lives in the production folder and can be diffed.
- Support for common libraries: MoviePy, Manim, Remotion components, HyperFrames, Blender Python API, procedural SVG rigs.
- “Compile scene” step that turns code into frames or a partial MP4 before final assembly.

### 2.7 Stickman-Specific Production Tools
- Procedural Forward Kinematics character rigs.
- Expression and pose libraries.
- 2.5D pipeline: 2D cutouts + simple Blender environments rendered with EEVEE.
- Automatic character consistency checks across scenes.
- Recipe templates for “ancient humans”, “history explainer”, “psychology stickman”, etc.

### 2.8 Satisfying / Process Mode Support
- Ability to ingest or generate long continuous process footage.
- Loop detection and seamless looping tools.
- Minimal text / caption density controls.
- “Peak moment” detection for Shorts cutting (the most satisfying climax).
- Optional light narrative layer that can be turned off completely.

**v2 – Seamless loop engineering note:**
“Identical first and last frame” is **not** a reliable loop strategy with current I2V models. Practical path = cross-fade tail-to-head + algorithmic seam score validation, not reliance on the model producing a perfect loop by itself.

---

## 3. Research & Strategy Features (Deepened)

### 3.1 Competitor Outlier Watchlist
- User maintains a list of competitor channels (including stickman, satisfying, and ambient leaders).
- Background job continuously checks for videos that are 2.5×–10× the channel’s median performance.
- Creates Opportunity cards with:
  - Why it likely worked (topic, packaging, timing, format, visual style)
  - Suggested angle for our channel
  - Matching recipe + visual mode recommendation
- Special detectors for stickman pose language and satisfying transformation arcs.

### 3.2 Audience Idea Miner v2
- Expand beyond YouTube comments:
  - Reddit threads in relevant subreddits
  - X / Twitter conversations
  - Google “People Also Ask” and related searches
  - Existing video comment sections of outliers
  - TikTok / Shorts comment mining where available
- Rank ideas by demand + competition + fit to current pillars and visual mode.
- One-click “Create content idea from this”.
- For satisfying channels: mine “oddly satisfying” and process-related searches.

**v2 note:** Respect API boundaries. Analytics retention/CTR/traffic data is only available for owned or authorized channels. Competitor comment mining must use only public data and clearly label “public data” vs “owned-channel data”.

### 3.3 Content Pillar Health Score
- Dashboard that visualizes production volume and performance per pillar.
- Warns when a pillar is over- or under-represented relative to the strategy.
- Suggests the next video that best restores balance.
- Tracks performance separately for narrative vs non-narrative (satisfying) content.

### 3.4 Trend → Recipe + Visual Mode Matcher
- When a trend or outlier is detected, the system scores fit against the shipped recipes **and** the available visual modes.
- Recommends the best recipe + visual mode combination and auto-drafts a high-level outline or scene list.
- Can suggest “this topic is better as stickman code” or “this is a pure satisfying process video”.

### 3.5 Format Performance Intelligence
- Track which visual modes and archetypes are performing best for the channel over time.
- Surface insights such as “Stickman explainers retain 23 % better than AI-image slideshows on this channel” or “Satisfying process Shorts drive the majority of new subscribers”.

---

## 4. Multi-Channel & Scale Features (Deepened)

### 4.1 True Multi-Channel Support
- One agent instance can manage multiple YouTube channels.
- Each channel has its own:
  - Brand kit
  - Visual mode defaults
  - Recipes / content pillars
  - Approval queue
  - Analytics & learning history
  - Preferred code engine / stickman style
- Clear channel switcher in the dashboard.
- Ability to share recipes or brand kits across channels when desired.

### 4.2 Role-Based / Team Approvals
- Different approval gates can be assigned to different people (or left to the single operator).
- Useful when the project is used by a small team or agency.
- Example: one person approves scripts, another approves final media & brand compliance.

### 4.3 Cost & Quota Guardrails
- Per-provider monthly spend / token / second caps.
- Automatic fallback when a paid provider is exhausted or rate-limited.
- Production cost estimate shown in Review before approval.
- Global “max cost per video” setting.
- Separate budgets for generative video vs image vs TTS.
- $0 mode that forces all free/local backends.

**v2 – Cost telemetry & hard enforcement:**
- Log every paid call (provider, seconds/tokens/images, price) to a per-production cost journal.
- **Hard intercept before the call**: when a call would exceed the remaining budget, refuse it and surface a clear error. Soft post-facto reporting is not enough.
- Pricing must be configuration-driven (Seedance, Gemini Omni, Kling, etc. change frequently).

### 4.4 Batch Production Mode
- “Produce the next N videos in the calendar” as a single batch.
- Human reviews the whole batch (or samples) instead of one-by-one.
- Useful once the quality bar is trusted.
- Especially powerful for stickman and kinetic formats where variance is lower.

### 4.5 Channel Template Library
- Pre-configured channel templates for common successful formats:
  - Classic stock history
  - Stickman explainer
  - Satisfying process Shorts
  - Ambient / lo-fi
  - Kinetic quiz / facts
  - Paper-to-explainer / research digest
- One-click “Start from this template” that sets visual mode, brand kit skeleton, and default recipes.

---

## 5. Learning & Feedback Loop Upgrades (Deepened)

### 5.1 Scene-Level Retention Learning
- Tag every scene with type (hook, story beat, evidence, CTA, visual style, stickman beat, satisfying peak, etc.).
- After 7–14 days, aggregate which scene types retain best for this channel.
- Bias future script generation, visual choices, and code scene templates toward high-performing patterns.
- Separate models for narrative vs non-narrative content.

**v2 additions:**
- Scene tags must also include **engine** and **code-pattern** dimensions (Manim vs Remotion vs HyperFrames vs stock, line count, dependency count, render time). This answers “Manim math scenes vs Remotion chart scenes — which retains better on this channel?”.
- Prefer relative retention performance (vs similar videos) over absolute retention to reduce noise from length, publish time, and audience size.

### 5.2 Comment → Next Video Feedback
- High-engagement comments are automatically surfaced.
- One-click actions: “Draft reply”, “Turn into content idea”, “Add to FAQ / pinned comment”, “Generate stickman version of this question”.
- Sentiment and topic clustering across the channel.

### 5.3 Controlled A/B Experiments (Title / Thumbnail / Hook / Visual Mode)
- Full statistical experiments with the existing 95 % confidence threshold.
- Results flow back into the generators as preferred patterns.
- Can experiment with entire visual modes (e.g. stickman vs AI-image on the same script).

**v2 note:** Decision metric must be declared at experiment creation and stay consistent in the report. Title/thumbnail experiments → watch-time share primary, CTR secondary. Visual-mode experiments → scene-level retention curves + average view duration.

### 5.4 Post-Publish Improvement Report
- 24 h and 7 d after publish, generate a short, actionable report:
  - Where viewers left
  - Which scenes under-performed
  - Suggested script / visual / code changes for the next similar video
- Operator can approve the lesson so it becomes part of the channel’s permanent knowledge.
- For satisfying content: report on which process stages held attention longest.

**v2 addition:** Reports should include a **cost vs performance** dimension. If a high-cost AI-video scene retains no better than a low-cost stock scene, explicitly recommend reallocating budget.

### 5.5 Cross-Format Learning
- When a channel runs multiple visual modes, learn which topics work better in which mode.
- Automatically suggest the best mode for a new idea based on historical performance.
- Recommendations must respect current $0 mode / remaining budget (auto-downgrade and label the reason).

---

## 6. Review Stage Deep Dive (Expanded)

The Review stage is the critical human gate. It should become a full **Production Readiness Console**.

### 6.1 Core Review Capabilities (Existing + Strengthened)
- Full timeline scrubber with scene markers.
- Side-by-side script vs rendered video.
- Caption preview and edit.
- Audio waveform + ducking visualization.
- Brand compliance score and violation list.
- Cost breakdown (TTS, images, video seconds, compute).
- Evidence / source desk for factual claims.
- Media rights checklist.
- One-click “Approve & Queue”, “Request changes”, “Regenerate scene X”.

**v2 core additions:**
- Engine strip on the timeline (color-coded per scene). Click to expand source path, engine version, render time, determinism status.
- Cost-per-second overlay so the operator can see “this AI video segment cost X” while watching.

### 6.2 New Review Features
- Code scene inspector: view and lightly edit the source of programmatic scenes.
- Character consistency panel (stickman): show all character appearances across the video.
- Loop quality check (ambient / satisfying): visual indicator of seam quality.
- Retention prediction overlay on the timeline.
- Multi-variant comparison: if A/B thumbnails or hooks were generated, preview them here.
- Platform-specific preview: switch between 16:9, 9:16, and square safe areas.
- Accessibility pass: contrast, caption readability, flashing content warnings.
- Altered media / AI disclosure helper: auto-suggest the correct YouTube altered-content settings.

**v2 Review features:**
- Determinism audit panel for code scenes (frame-output hash stability across two renders).
- TTS pronunciation issue list (faster-whisper read-back vs original script) with “re-narrate this line”.
- Consent ledger link when a cloned voice is used (active / revoked / scope mismatch blocks approval).
- AI disclosure preview: predicted requirement + suggested description text, one-click write into upload metadata.

### 6.3 Approval Workflow Enhancements
- Partial approvals (approve script but request visual changes).
- Comment threads on specific timestamps or scenes.
- “Approve with notes” that feed into the learning system.
- Batch approve for trusted low-variance formats (certain stickman or kinetic templates).
- “Approve and freeze dependencies” option: freeze engine versions, model versions, and Brand Kit snapshot so the approved production stays reproducible even after later upgrades.

---

## 7. Publishing, Scheduling & Distribution (Deepened)

### 7.1 Core Publishing
- YouTube upload with privacy, schedule, playlist, and end-screen support.
- Altered content / synthetic media disclosure flags.
- Automatic Shorts cut + separate approval for each Short.
- Multi-language dubbed versions with per-language approval.

**v2 – AI disclosure automation:**
- Disclosure decision is based on “photorealistic + meaningfully altered/generated”, not simply “used AI”.
- Animation, fantasy, and light edits do not require the pre-upload label; photorealistic AI video/image does. System auto-computes `disclosure_required` and shows the reasoning in Review.
- Operator can override; the override reason is logged.
- Even when the label is not required, the system can still suggest a transparent description note (“This video uses programmatic animation and AI-assisted scripting”).

### 7.2 Advanced Scheduling
- Optimal time suggestions based on historical performance and audience geography.
- Cadence guardrails (don’t over-publish in one pillar).
- “Evergreen queue” for ambient / satisfying content that can be scheduled far ahead.
- Conflict detection across multiple channels managed by the same instance.
- Scheduler must reserve render window for slow engines (Blender EEVEE, ManimGX). If render is delayed, recompute a feasible publish time instead of failing at the last moment.

### 7.3 Distribution Pack Enhancements
- Platform-native copy variants (TikTok hook style vs LinkedIn professional vs X thread).
- Automatic vertical re-frames and safe-zone adjustments.
- Burned vs soft captions options.
- Thumbnail variants optimized per platform.
- One-click push to Postiz / Typefully / Buffer or native APIs.
- Tracking links / UTM support for later attribution.
- Before push, validate that the target platform supports the media type, duration, and caption format (avoid sending 16:9 long-form to vertical-only destinations without conversion).

### 7.4 Post-Publish Automation
- Auto-add to relevant playlists.
- Community post / teaser generation.
- Cross-promotion suggestions between channels.
- “First 24 h” monitoring alerts (unusual drop-off, comment spikes, etc.).
- 24 h monitoring should pull relative retention performance and thumbnail CTR where available, and gracefully handle empty results from certain Analytics query scopes.

---

## 8. Localization & Repurposing (Deepened)

### 8.1 Localization
- 10+ languages: translated metadata, dubbed audio, captions.
- Per-language visual tweaks if needed (text expansion handling).
- Multi-audio track support where YouTube allows.
- Approval gate per language.
- For programmatic / stickman content, prefer re-rendering the text layer (code variables) over hard-burned subtitles. Layered caching makes multi-language far cheaper.

### 8.2 Repurposing Engine
- Automatic 3+ vertical Shorts from long-form with independent approval.
- “Peak moment” Shorts for satisfying content.
- Quote cards / kinetic text versions for social.
- Thread / carousel generation for X and LinkedIn.
- Audio-only / podcast version extraction.
- Blog post or newsletter draft from the script + key visuals.
- Shorts cutting should be loop-quality aware for ambient/satisfying sources and prefer scene boundaries for narrative sources.

---

## 9. Analytics, Learning & Engagement (Deepened)

### 9.1 Analytics
- 24 h / 7 d / 28 d views, CTR, AVD, audience retention graphs.
- Scene-aware retention (which visual modes and scene types hold viewers).
- Traffic source breakdown.
- Revenue estimates where available.
- Multi-channel comparison dashboard.
- Analytics access should be wrapped in a dedicated, testable adapter (quota-aware, incremental pull) rather than scattered through pipeline code.

### 9.2 Learning Engine
- Controlled experiments with statistical significance.
- Automatic recommendation of next best actions.
- Growing “channel memory” of what works (hooks, visual styles, topics, code patterns, **engine patterns**).
- Explicit “approve this lesson” so the system only learns from confirmed insights.

### 9.3 Engagement
- Comment sync and spam quarantine.
- Reply drafting with brand voice.
- Audience idea mining from comments.
- Sentiment tracking over time.
- Community post suggestions based on recent performance.
- Reply drafts can include “code-scene Q&A” mode (reference the original scene source or formula when viewers ask technical questions).

---

## 10. Developer / Architecture Features (Deepened)

### 10.1 Split the Monolith
- Break `index.js` (71 routes) into modular route groups.
- Introduce a clear service layer.
- Make adding new providers, recipes, visual engines, or export targets safer.
- Scene compile/render should be an independent, sandboxable service boundary so agent-generated code never runs inside the main API process.

### 10.2 Plugin / Provider System
- Standardized interface for:
  - Text models
  - TTS
  - Image generators
  - Video generators
  - Code / motion engines (MoviePy, Blender, Manim, Remotion, HyperFrames…)
  - Export / distribution targets
- New backends can be added without touching core pipeline code.
- Code/motion engine plugins expose `compile()` and `render()` as separate stages (compile = validate + intermediate representation + determinism check; render = frames / partial MP4). This enables “compile-only” static checks and clean frame-cache keys.
- TTS plugins must declare `supports_cloning`. Cloning follows the consent-ledger path and is never mixed into generic synthesize logic.

### 10.3 Richer MCP Tool Surface
Existing + new tools that external AI clients can safely call:

- `run_full_pipeline`
- `approve_and_publish`
- `get_quality_report`
- `set_visual_mode`
- `list_channel_brand_kits`
- `generate_code_scene`
- `render_stickman_preview`
- `check_loop_quality`
- `list_code_engines` / `select_code_engine(scene_type, hardware_profile)`
- `compile_scene(scene_source, engine)`
- `render_scene(scene_id, force_rebuild)`
- `get_production_cost_report(production_id)`
- `check_voice_consent(voice_id)`
- `suggest_ai_disclosure(production_id)`
- `evaluate_loop_seam(clip_path)`
- `transcribe_narration(audio_path)`
- `draft_distribution_pack(production_id, targets)`  # creates drafts, never publishes by default

Design philosophy: local-first, guardrailed, quality gates in front of any publish action.

### 10.4 Stronger Local-First / $0 Mode
- After initial setup, the entire pipeline (research excepted) can run with zero external API calls:
  - Ollama / LM Studio for text
  - Kokoro / Piper / Edge-TTS for voice
  - Local image models or pure stock
  - Local slideshow / Remotion / MoviePy / Blender / Manim rendering
- Explicit “$0 mode” toggle in the dashboard that disables all paid providers.
- **$0 mode is enforced at runtime**, not just by configuration. Any attempt to call a paid provider while $0 is on must throw a clear error and be logged.
- Default TTS under $0 mode: Kokoro-82M (≈4× real-time on 8 CPU cores, Apache 2.0, many voices). Piper as offline embedded fallback.

### 10.5 Scene-as-Code Infrastructure
- First-class support for storing, versioning, and rendering scenes written as code.
- Sandboxed execution for safety.
- Caching of rendered frames so re-renders are cheap.
- Diffable scene history for learning and debugging.
- Scene source lives under `productions/{id}/scenes/` (version-controlled). Large frame caches live under `.cache/` and stay out of git.
- Determinism check is a hard gate at compile time for engines that claim determinism.

### 10.6 Observability & Reliability
- Better structured logging per pipeline stage.
- Per-production cost and time tracking.
- Failure recovery and partial resume.
- Health checks for all external providers and local renderers.
- Startup hardware capability probe (CPU cores, GPU model/VRAM, free disk for frame cache, ffmpeg version). Warn early when hardware cannot support the selected engine.
- Aggregate render time and failure rate **per engine** so Format Performance Intelligence and health checks can recommend demotions.

---

## 11. Suggested Implementation Priority (Updated)

| Priority | Feature | Why first | Depends on visual mode? |
|----------|---------|-----------|--------------------------|
| P0 | Verified Demo + Golden Samples (including one stickman + one free path) | Unblocks marketing & trust | No |
| P0 | Expanded Visual Mode configuration + fallbacks + $0 paths | Core to supporting all faceless types cleanly | Yes |
| P0 | Basic Code / Stickman engine support (MoviePy or simple procedural) | Unlocks one of the hottest 2026 formats without paid video models | Yes |
| P1 | Remotion / HyperFrames / Motion path | Biggest quality jump for the majority of channels | Strongly benefits most modes |
| P1 | Brand Kit + voice consistency + character bible | Makes channels look & sound intentional | No |
| P1 | External distribution (Postiz etc.) | Closes the “actually publish everywhere” loop | No |
| P1 | Deepened Review Console (code inspector, consistency, loop checks) | Makes the human gate actually usable at scale | Helps all modes |
| P1 | Scene determinism checks + engine-aware compile | Reproducibility is a prerequisite for agent-driven production and serious A/B learning | Code / programmatic |
| P1 | Voice-cloning consent ledger + watermarking | 2026 cloning is a permission & provenance problem, not only a quality problem | Voice cloning |
| P1 | AI disclosure auto-decision | YouTube’s 2026 rules are clearer for photorealistic AI; automation reduces misses and manual judgment | AI image / AI video / avatar |
| P2 | Scene-level repair + retention heatmap | Reduces waste and improves quality | Helps all modes |
| P2 | Cost / quota guardrails + true $0 mode + per-call hard intercept | Protects users who enable generative video | Critical for AI-video mode |
| P2 | Satisfying / ambient / process mode tooling + seam-score pipeline | Captures a large non-narrative segment | Yes |
| P2 | MCP tool surface expansion (compile / render / cost / consent / disclosure) | Lets external AI clients drive production safely and auditably | All |
| P3 | Multi-channel + batch mode + channel templates | Scale | No |
| P3 | Deeper learning loops, competitor watchlists, format intelligence | Compounding advantage | No |
| P3 | Hardware capability probe + per-engine health aggregation | Programmatic engines are GPU/CPU sensitive; early warning beats mid-render failure | Code / programmatic |
| Later | Full Blender 2.5D pipeline, advanced Manim integration, avatar support | Nice-to-have for power users | Optional |

---

## 12. Configuration Sketch (per channel / recipe) — Updated

```yaml
channel:
  id: "history-uncovered"
  name: "History Uncovered"
  visual_mode:
    primary: "hybrid"               # or "stickman_code", "satisfying_process", etc.
    generative_video:
      enabled: false
      max_paid_seconds_per_video: 0
    motion_engine: "remotion"
    code_engine:
      enabled: true
      tools: ["moviepy", "remotion"]
    brand_kit: "dark-cinematic-history"
  voice:
    provider: "kokoro"
    voice_id: "narrator-deep"
  recipes:
    - faceless-history
    - quiz-did-you-know
    - stickman-explainer
  distribution:
    youtube: true
    shorts: true
    tiktok: true
    auto_cross_post: false
  learning:
    track_format_performance: true
```

**v2 richer example (math / paper explainer channel):**

```yaml
channel:
  id: "math-explained"
  name: "Math Explained"
  visual_mode:
    primary: "programmatic"
    code_engine:
      enabled: true
      language: "python"
      tools: ["manim_community", "moviepy"]
      determinism_required: true
      sandbox: "subprocess"
    programmatic_renderer_preference:
      math_animation: "manim_community"
      diagrams_charts: "remotion"
    generative_video:
      enabled: false
    ai_disclosure:
      auto_suggest: true
      photorealistic_threshold: "meaningfully_altered"
  voice:
    provider: "kokoro"
    voice_id: "narrator-clear"
    cloning:
      enabled: false
      consent_ledger_required: true
  cost:
    mode: "$0"
    per_provider_caps:
      generative_video: 0
      image: 0
      tts: 0
    telemetry:
      log_per_call: true
      log_path: "productions/{id}/cost.jsonl"
  distribution:
    youtube: true
    shorts: true
    postiz:
      enabled: true
      permission: "draft"       # draft | schedule | publish
  learning:
    track_format_performance: true
    track_engine_performance: true
```

This structure lets a pure stock-history channel stay almost free, a stickman channel run entirely on code + local TTS, a satisfying channel focus on process footage and loops, a math/paper channel run fully local with Manim, and a high-retention storytime channel optionally turn on generative video with clear spend limits.

---

## 13. Research-Backed Insights Incorporated

- Stickman / 2D / 2.5D explainers are among the strongest performing faceless formats in 2026 and frequently use procedural or code-driven pipelines rather than pure generative video.
- Satisfying, process, timelapse, and ambient channels monetize via watch time and do not require strong narrative or generative video models.
- Tools such as MoviePy, Blender (EEVEE + Python), Manim, Remotion, HyperFrames, and SVG + GSAP are actively used in real production pipelines and are agent-friendly.
- Many successful operators keep generative video as an optional accelerator, not the foundation.
- Human approval gates, brand consistency, and learning loops remain the differentiator for a serious self-hosted agent versus simple “topic → MP4” scripts.

**v2 research-backed insights:**

- Programmatic video tools now have a clear agent-oriented division of labor (HyperFrames for single-file agent HTML, Remotion + component registries for charts/UI, Manim for math, Blender for 3D/2.5D, MoviePy for assembly). The system should let agents choose by scene type, not force one engine.
- Determinism is a hard requirement for agent-generated scenes. Without it, scene-level repair and A/B learning become unreliable.
- Local TTS in 2026 is good enough for true $0 narration (Kokoro-82M ≈ 4× real-time on 8 cores, Apache 2.0). Cloning must stay a separate, consent-ledger-governed path.
- The bottleneck for voice cloning has moved from quality to permission and provenance. Consent ledgers + watermarking are production requirements.
- AI disclosure should be decided by “photorealistic + meaningfully altered”, matching YouTube’s 2026 policy. Animation and fantasy scenes do not need the pre-upload label by default.
- Generative-video per-second pricing varies widely and changes often. Pricing must be config-driven and budget checks must run **before** the call.
- “Same first and last frame” is not a reliable loop strategy. Practical approach = cross-fade + seam-score validation.
- Distribution schedulers differ sharply in agent capability and permission models. Default agent permission should be draft/schedule; “publish now” only after explicit human authorization.

---

*Document generated and expanded for the youtube-automation-agent project after deep research into current faceless formats, stickman production methods, satisfying/ambient channels, and code-driven video tools.*  
*v2 adds agent workflow orchestration, programmatic engine selection matrix, voice-cloning compliance guardrails, seamless-loop algorithmization, AI-disclosure automation, cost telemetry, MCP tool surface expansion, and operational observability.*  
*Keep this file in the repo (e.g. `docs/feature-backlog.md`) and update it as items move to “Done”.*
