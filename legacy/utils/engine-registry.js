'use strict';

/**
 * Code / Motion Engine Registry (feature backlog v2, sections 0.2-0.3, 2.6, 10.2, 10.5, 10.6)
 *
 * Scene-as-code infrastructure: an engine selection matrix (scene type +
 * hardware profile → engine), a startup hardware capability probe, static
 * determinism analysis for agent-generated scene code, a compile/render
 * pipeline with frame caching, and a built-in zero-dependency SVG stickman
 * engine that renders through FFmpeg only.
 */

const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs').promises;
const os = require('os');
const path = require('path');

const { runFFmpeg, getFFmpegPath } = require('./ffmpeg');

// ---- Engine catalog (backlog 0.3 "Programmatic Video Engine Selection Matrix") ----

const ENGINES = {
  remotion: {
    id: 'remotion',
    language: 'typescript',
    runtime: 'node',
    license: 'Free ≤ 3 people; company license ~$100/mo',
    frames: 'Component is a function of frame number',
    bestFor: ['charts', 'code_highlighting', 'data_driven_ui', 'text_motion'],
    hardware: { gpu: 'optional' },
    deterministic: true,
    available: () => false, // not installed in this environment
    availabilityReason: 'Remotion requires a React project scaffold; add REMOTION_PROJECT_DIR to enable.'
  },
  hyperframes: {
    id: 'hyperframes',
    language: 'html',
    runtime: 'browser',
    license: 'Apache 2.0; no per-render fee',
    frames: 'Headless Chrome seeks frame-by-frame and screenshots',
    bestFor: ['agent_generated_html', 'single_file_composition', 'gsap_animation'],
    hardware: { gpu: 'optional' },
    deterministic: true,
    available: () => false,
    availabilityReason: 'HyperFrames needs headless Chrome (Playwright) capture wiring; enable via HYPERFRAMES_ENABLED=1.'
  },
  motion_canvas: {
    id: 'motion_canvas',
    language: 'typescript',
    runtime: 'node',
    license: 'MIT',
    frames: 'Editor plays and saves every frame',
    bestFor: ['technical_explainers', 'complex_timelines'],
    hardware: { gpu: 'optional' },
    deterministic: true,
    available: () => false,
    availabilityReason: 'Motion Canvas requires an npm project scaffold.'
  },
  revideo: {
    id: 'revideo',
    language: 'typescript',
    runtime: 'node',
    license: 'MIT',
    frames: 'renderVideo() to file',
    bestFor: ['embeddable_render_engine', 'headless_render'],
    hardware: { gpu: 'optional' },
    deterministic: true,
    available: () => false,
    availabilityReason: 'Revideo requires an npm project scaffold.'
  },
  manim: {
    id: 'manim',
    language: 'python',
    runtime: 'python',
    license: 'Free / open source',
    frames: 'Programmatic math animation',
    bestFor: ['math_animation', 'algorithm_visualization'],
    hardware: { gpu: 'optional' },
    deterministic: true,
    available: () => false,
    availabilityReason: 'Install Manim Community (pip install manim) to enable.'
  },
  blender: {
    id: 'blender',
    language: 'python',
    runtime: 'python',
    license: 'Free',
    frames: 'Realistic / stylized 3D via Python API',
    bestFor: ['realistic_3d_shot', '2.5d_characters'],
    hardware: { gpu: 'required', vram: 4 },
    deterministic: true,
    available: () => false,
    availabilityReason: 'Install Blender to enable.'
  },
  moviepy: {
    id: 'moviepy',
    language: 'python',
    runtime: 'python',
    license: 'Free',
    frames: 'Editing, compositing, titles',
    bestFor: ['assembly', 'simple_effects', 'titles'],
    hardware: { gpu: 'optional' },
    deterministic: true,
    available: () => false,
    availabilityReason: 'pip install moviepy to enable.'
  },
  'ffmpeg-kinetic': {
    id: 'ffmpeg-kinetic',
    language: 'javascript',
    runtime: 'local',
    license: 'Free',
    frames: 'FFmpeg filtergraph drawings (drawbox/drawtext/fade/zoompan)',
    bestFor: ['kinetic_text', 'stickman_frames', 'process_overlays'],
    hardware: { gpu: 'optional' },
    deterministic: true,
    available: () => true,
    availabilityReason: 'Built-in (FFmpeg only).'
  }
};

// Deterministic scene-type → engine matrix (backlog 0.3 "Agent decision rules")
const SCENE_TYPE_ENGINE_MATRIX = {
  math_animation: ['manim', 'remotion', 'ffmpeg-kinetic'],
  algorithm_visualization: ['manim', 'remotion', 'ffmpeg-kinetic'],
  charts: ['remotion', 'ffmpeg-kinetic'],
  code_highlighting: ['remotion', 'ffmpeg-kinetic'],
  data_driven_ui: ['remotion', 'ffmpeg-kinetic'],
  text_motion: ['ffmpeg-kinetic', 'remotion'],
  stickman_beat: ['ffmpeg-kinetic', 'remotion', 'moviepy'],
  agent_generated_html: ['hyperframes', 'ffmpeg-kinetic'],
  assembly: ['ffmpeg-kinetic', 'moviepy'],
  realistic_3d_shot: ['blender', 'ffmpeg-kinetic'],
  complex_timelines: ['motion_canvas', 'revideo', 'remotion'],
  embeddable_render: ['revideo', 'remotion'],
  simple_effects: ['moviepy', 'ffmpeg-kinetic']
};

// Determinism rules: forbidden non-deterministic calls for code scenes
const DETERMINISM_PATTERNS = [
  { pattern: /\bDate\.now\s*\(/g, id: 'date_now', suggestion: 'Use a fixed timestamp constant or derive time from the scene duration.' },
  { pattern: /\bnew\s+Date\s*\(/g, id: 'new_date', suggestion: 'Use a fixed timestamp constant instead of the current clock.' },
  { pattern: /\brequestAnimationFrame\s*\(/g, id: 'raf', suggestion: 'Compute positions from the frame number, not wall-clock callbacks.' },
  { pattern: /\bperformance\.now\s*\(/g, id: 'performance_now', suggestion: 'Compute positions from the frame number, not wall-clock timers.' },
  { pattern: /\bMath\.random\s*\(/g, id: 'math_random', suggestion: 'Use a seeded PRNG (e.g. mulberry32 with a fixed seed constant).' },
  { pattern: /\bprocess\.env\b/g, id: 'process_env', suggestion: 'Scene code must not read environment variables; pass config as scene inputs.' }
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function seededRandom() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class EngineRegistry {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
    this.frameCacheDir = options.frameCacheDir || path.join(process.cwd(), '.cache', 'frames');
    this.compiledSceneDir = options.compiledSceneDir || path.join(process.cwd(), 'data', 'productions');
    this._hardwareProbe = null;
  }

  listEngines() {
    return Object.values(ENGINES).map(engine => ({
      id: engine.id,
      language: engine.language,
      runtime: engine.runtime,
      license: engine.license,
      bestFor: engine.bestFor,
      deterministic: engine.deterministic,
      hardware: engine.hardware,
      available: engine.available(),
      availabilityReason: engine.availabilityReason
    }));
  }

  getEngine(engineId) {
    return ENGINES[engineId] || null;
  }

  // ---- Hardware capability probe (backlog 10.6) ----

  async probeHardware(options = {}) {
    if (this._hardwareProbe && !options.force) return this._hardwareProbe;
    const cpus = os.cpus();
    const profile = {
      cpuModel: cpus.length ? cpus[0].model.trim() : 'unknown',
      cpuCores: cpus.length,
      totalMemoryGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
      freeMemoryGB: Number((os.freemem() / 1024 ** 3).toFixed(1)),
      gpu: null,
      vramGB: null,
      ffmpegVersion: null,
      freeDiskGB: null,
      checkedAt: new Date().toISOString()
    };

    try {
      const { stdout } = await new Promise((resolve, reject) => {
        execFile(getFFmpegPath(), ['-version'], { timeout: 5000 }, (err, so) => err ? reject(err) : resolve({ stdout: so }));
      });
      profile.ffmpegVersion = String(stdout).split('\n')[0].split(' ')[2] || 'installed';
    } catch (error) {
      profile.ffmpegVersion = 'missing';
    }

    try {
      await fs.access(path.join(process.cwd(), 'node_modules', '.bin'));
      profile.freeDiskGB = Number(((await fs.statfs ? await fs.statfs(process.cwd()) : null)?.bavail * 4096 / 1024 ** 3).toFixed(1));
    } catch (error) {
      profile.freeDiskGB = null;
    }

    this._hardwareProbe = profile;
    return profile;
  }

  // ---- Engine selection (matrix + hardware-aware) ----

  async selectCodeEngine(sceneType, hardwareProfileOverride) {
    const matrixRow = SCENE_TYPE_ENGINE_MATRIX[sceneType] || ['ffmpeg-kinetic'];
    const hardware = hardwareProfileOverride || await this.probeHardware();
    const candidates = [];
    for (const engineId of matrixRow) {
      const engine = ENGINES[engineId];
      if (!engine) continue;
      const reasons = [];
      if (!engine.available()) reasons.push(engine.availabilityReason);
      if (engine.hardware.gpu === 'required' && !hardware.gpu) reasons.push(`requires GPU but none detected (${hardware.cpuModel})`);
      if (engine.hardware.vram && (!hardware.gpu || (hardware.vramGB || 0) < engine.hardware.vram)) {
        reasons.push(`needs ≥${engine.hardware.vram}GB VRAM`);
      }
      candidates.push({
        engine: engineId,
        chosen: reasons.length === 0,
        reasons
      });
    }
    const chosen = candidates.find(c => c.chosen);
    if (!chosen) {
      return {
        engine: 'ffmpeg-kinetic',
        chosen: false,
        hardware,
        candidates,
        note: 'No preferred engine available on this hardware; falling back to the built-in FFmpeg kinetic engine and reporting the mismatch explicitly instead of silently degrading.'
      };
    }
    return { engine: chosen.engine, chosen: true, hardware, candidates };
  }

  // ---- Determinism static analysis (backlog 1.2 v2 / 2.1 v2) ----

  analyzeDeterminism(source) {
    const violations = [];
    for (const rule of DETERMINISM_PATTERNS) {
      rule.pattern.lastIndex = 0;
      const matches = source.match(rule.pattern);
      if (matches) {
        violations.push({ id: rule.id, occurrences: matches.length, suggestion: rule.suggestion });
      }
    }
    return {
      deterministic: violations.length === 0,
      violations,
      checkedAt: new Date().toISOString()
    };
  }

  // ---- Compile / render pipeline (backlog 10.2 / 10.5) ----

  /**
   * compileScene: validate + intermediate representation + determinism check.
   * compile-only static checks; never executes agent code.
   */
  async compileScene(sceneSource, engineId, options = {}) {
    const engine = ENGINES[engineId];
    if (!engine) throw new Error(`Unknown engine: ${engineId}`);
    const compileReport = {
      engine: engineId,
      language: engine.language,
      syntaxOk: true,
      determinism: this.analyzeDeterminism(sceneSource),
      sourceLines: String(sceneSource).split('\n').length,
      warnings: []
    };

    // For the built-in engine the source is a scene spec (JSON), not code.
    if (engineId === 'ffmpeg-kinetic') {
      compileReport.spec = this._parseBuiltInSpec(sceneSource);
      if (!compileReport.spec) {
        compileReport.syntaxOk = false;
        compileReport.warnings.push('Built-in engine expects a JSON scene spec (kind, durationSeconds, beat list).');
      }
    } else {
      // Generic sanity checks for external engines
      const trimmed = String(sceneSource).trim();
      if (!trimmed) {
        compileReport.syntaxOk = false;
        compileReport.warnings.push('Scene source is empty.');
      }
    }

    if (options.requireDeterminism !== false && !compileReport.determinism.deterministic) {
      compileReport.rejected = true;
      compileReport.warnings.push('Determinism violation: fix the flagged calls before rendering (scene outputs must be a pure function of inputs).');
    }

    if (this.db) {
      await this.db.saveSceneCodeRevision({
        productionId: options.productionId || 'compile_only',
        sceneId: options.sceneId || 'compile_only',
        engine: engineId,
        language: engine.language,
        source: String(sceneSource),
        compileReport,
        determinismStatus: compileReport.determinism.deterministic ? 'deterministic' : 'violations_found',
        revision: options.revision || 1,
        renderTimeMs: null
      });
    }

    return compileReport;
  }

  _parseBuiltInSpec(source) {
    try {
      const spec = typeof source === 'string' ? JSON.parse(source) : source;
      if (!spec || typeof spec !== 'object') return null;
      if (!['stickman', 'kinetic_text', 'process_overlay'].includes(spec.kind)) return null;
      if (!Number.isFinite(spec.durationSeconds) || spec.durationSeconds <= 0) return null;
      return {
        kind: spec.kind,
        durationSeconds: spec.durationSeconds,
        width: spec.width || 1280,
        height: spec.height || 720,
        fps: spec.fps || 24,
        background: spec.background || '#0b0f14',
        accent: spec.accent || '#ffd166',
        character: spec.character || {},
        caption: spec.caption || {},
        beats: Array.isArray(spec.beats) ? spec.beats : []
      };
    } catch (error) {
      return null;
    }
  }

  /**
   * renderScene: renders the compiled scene to a partial MP4.
   * Only the built-in ffmpeg-kinetic path executes here; external engines
   * (manim/remotion/blender) are routed through their own runners, and if
   * unavailable we report instead of silently degrading.
   */
  async renderScene(compileReport, options = {}) {
    if (!compileReport || compileReport.rejected) {
      throw new Error('Scene was rejected at compile time; fix determinism violations first.');
    }
    const engineId = compileReport.engine;
    const started = Date.now();

    if (engineId !== 'ffmpeg-kinetic') {
      const engine = ENGINES[engineId];
      if (!engine.available()) {
        throw new Error(`Engine "${engineId}" is not available in this environment: ${engine.availabilityReason}`);
      }
      throw new Error(`External engine runner for "${engineId}" is not wired; use the built-in ffmpeg-kinetic engine.`);
    }

    const spec = compileReport.spec;
    const outputDir = options.outputDir || path.join(this.compiledSceneDir, options.productionId || 'standalone', 'scenes');
    await fs.mkdir(outputDir, { recursive: true });
    const outputPath = options.outputPath || path.join(outputDir, `${options.sceneId || 'scene'}_${Date.now()}.mp4`);

    // Deterministic frame cache key: hash of the normalized spec.
    const cacheKey = crypto.createHash('sha256').update(JSON.stringify(spec)).digest('hex').slice(0, 16);
    const cachePath = path.join(this.frameCacheDir, cacheKey + '.mp4');
    const cacheMetaPath = path.join(this.frameCacheDir, cacheKey + '.json');
    try {
      await fs.access(cachePath);
      const meta = JSON.parse(await fs.readFile(cacheMetaPath, 'utf8'));
      return { outputPath: cachePath, cached: true, renderTimeMs: meta.renderTimeMs, engine: engineId, cacheKey, spec };
    } catch (error) { /* cache miss: render below */ }

    const assPath = await this.writeSceneASS(spec);
    const assFilter = assPath ? this._buildAssBurnFilter(assPath) : null;
    const filter = this.buildBuiltInFilter(spec, assFilter);
    const totalFrames = Math.max(1, Math.round(spec.durationSeconds * spec.fps));
    const args = [
      '-y',
      '-f', 'lavfi', '-i', `color=c=${spec.background}:s=${spec.width}x${spec.height}:r=${spec.fps}:d=${spec.durationSeconds}`,
      '-vf', filter,
      '-frames:v', String(totalFrames),
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      outputPath
    ];
    await runFFmpeg(args);
    const renderTimeMs = Date.now() - started;

    await fs.mkdir(path.dirname(cacheMetaPath), { recursive: true });
    await fs.writeFile(cacheMetaPath, JSON.stringify({ renderTimeMs, spec, cacheKey, createdAt: new Date().toISOString() }));
    await fs.copyFile(outputPath, cachePath).catch(() => {});

    if (this.db) {
      await this.db.recordEngineStat({
        engine: engineId,
        sceneType: spec.kind,
        success: true,
        renderTimeMs,
        hardwareProfile: `${os.cpus().length} CPU, no GPU`
      });
    }

    return { outputPath, cached: false, renderTimeMs, engine: engineId, cacheKey, spec };
  }

  /**
   * Build an FFmpeg filtergraph for the built-in scene kinds:
   * stickman (procedural pose interpolation), kinetic_text, process_overlay.
   * Graphics use drawbox; all text is burned via an ASS subtitle track
   * (this build has no drawtext filter, and ASS gives word-level timing).
   */
  buildBuiltInFilter(spec, assFilter) {
    const { width, height } = spec;
    const duration = spec.durationSeconds;
    const parts = [];

    if (spec.kind === 'stickman') {
      // Procedural forward-kinematics stick figure: interpolate between poses
      // across beats; drawn with FFmpeg drawbox primitives.
      const char = spec.character || {};
      const skin = this._ffmpegColor(char.color || '#f4f4f6');
      const headR = Math.round((char.headRadius || 34) * (width / 1280));
      const frameCount = Math.max(2, Math.round(duration * spec.fps));
      const poseA = this._normalizePose(char.poseA || { larm: -25, rarm: 25, lleg: -12, rleg: 12 });
      const poseB = this._normalizePose(char.poseB || { larm: 35, rarm: -35, lleg: -8, rleg: 8 });
      // walking cycle: arms/legs swing in opposite phase, mirrored between A/B
      const swing = (angleA, angleB, frame) => {
        const phase = (frame / frameCount) * Math.PI * 2 * Math.max(1, Math.round(spec.beats.length || 2));
        const t = Math.sin(phase) * 0.5 + 0.5; // 0..1
        return angleA + (angleB - angleA) * t;
      };
      const poseTrack = [];
      for (let f = 0; f < frameCount; f++) {
        poseTrack.push({
          larm: swing(poseA.larm, poseB.larm, f),
          rarm: swing(poseA.rarm, poseB.rarm, f),
          lleg: swing(poseA.lleg, poseB.lleg, f),
          rleg: swing(poseA.rleg, poseB.rleg, f)
        });
      }
      // Downsample the track to a handful of key poses to keep the filtergraph
      // small; limbs are drawn as boxes anchored at fixed joints (a stylized
      // "motion trail" look — drawbox cannot rotate).
      const keyPoses = poseTrack.filter((_, i) => i % Math.max(1, Math.floor(frameCount / 8)) === 0);
      for (const [i, pose] of keyPoses.entries()) {
        const t = i / Math.max(1, keyPoses.length - 1);
        const alpha = i === 0 ? 1 : Math.min(1, 0.12 + t * 0.25);
        parts.push(this._stickmanDraw({ width, height, skin, headR, pose, alpha }));
      }
      // ground line
      parts.push(`drawbox=x=${Math.round(width * 0.25)}:y=${Math.round(height * 0.78)}:w=${Math.round(width * 0.5)}:h=2:color=${this._ffmpegColor(spec.accent || '#ffd166')}@0.5:t=fill`);
    }

    if (spec.kind === 'kinetic_text') {
      // Text itself is burned via the ASS track below; here we add the accent
      // underline sweep behind the caption band.
      const cap = spec.caption || {};
      const accent = this._ffmpegColor(cap.accent || spec.accent || '#ffd166');
      const bandH = Math.round(height * 0.14);
      parts.push(`drawbox=x=0:y=${Math.round(height * (cap.bandY ?? 0.72))}:w=iw:h=${bandH}:color=black@0.35:t=fill`);
      parts.push(`drawbox=x=${Math.round(width * 0.08)}:y=${Math.round(height * (cap.bandY ?? 0.72)) + bandH - 6}:w=${Math.round(width * 0.84)}:h=4:color=${accent}@0.9:t=fill`);
    }

    if (spec.kind === 'process_overlay') {
      // Progress bar for process/satisfying overlays (drawbox supports
      // expressions in w, so the fill grows over time).
      const barY = Math.round(height * 0.9);
      const barH = 12;
      parts.push(`drawbox=x=40:y=${barY}:w=iw-80:h=${barH}:color=white@0.15:t=fill`);
      parts.push(`drawbox=x=40:y=${barY}:w='(iw-80)*t/${duration.toFixed(2)}':h=${barH}:color=${this._ffmpegColor(spec.accent || '#ffd166')}@0.9:t=fill`);
    }

    if (!parts.length) {
      parts.push(`drawbox=x=0:y=0:w=iw:h=ih:color=${this._ffmpegColor(spec.background)}@0.05:t=fill`);
    }
    if (assFilter) {
      parts.push(assFilter);
    }
    return parts.join(', ');
  }

  /**
   * Write the caption part of a scene spec as an ASS subtitle track and
   * return the burn filter fragment. Word-level pop timing matches the
   * repo's kinetic caption philosophy.
   */
  async writeSceneASS(spec) {
    const cap = spec.caption || {};
    const text = String(cap.text || '').trim();
    if (!text) return null;

    const width = spec.width || 1280;
    const height = spec.height || 720;
    const fontSize = Math.round((cap.fontSize || 56) * (width / 1280));
    const fontColor = this._assColor(cap.color || '#ffffff');
    const accentColor = this._assColor(cap.accent || spec.accent || '#ffd166');
    const startT = cap.startSeconds ?? 0;
    const endT = cap.endSeconds ?? spec.durationSeconds;
    const y = Math.round(height * (cap.bandY ?? cap.y ?? 0.72));

    const words = text.split(/\s+/).filter(Boolean);
    const wordWindow = Math.max(0.25, (endT - startT) / Math.max(1, words.length));
    const events = [];
    // Full caption band for the whole window
    events.push(`Dialogue: 0,${this._assTime(startT)},${this._assTime(endT)},Scene,,0,0,0,,{\\an2\\pos(${Math.round(width / 2)},${y})}${words.map(w => `{\\alpha&H00&}${this._escapeAssText(w)}`).join(' ')}`);
    // Per-word pop highlight (kinetic effect)
    words.forEach((word, i) => {
      const ws = startT + i * wordWindow;
      const we = ws + wordWindow;
      events.push(`Dialogue: 1,${this._assTime(ws)},${this._assTime(we)},ScenePop,,0,0,0,,{\\an2\\pos(${Math.round(width / 2)},${y})}{\\c${accentColor}\\b1}${this._escapeAssText(word)}`);
    });

    const ass = [
      '[Script Info]',
      'ScriptType: v4.00+',
      `PlayResX: ${width}`,
      `PlayResY: ${height}`,
      'WrapStyle: 2',
      '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      `Style: Scene,Arial,${fontSize},${fontColor},&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,30,1`,
      `Style: ScenePop,Arial,${fontSize},&H000000FF,${fontColor},&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,3,1,2,60,60,30,1`,
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      ...events,
      ''
    ].join('\n');

    await fs.mkdir(this.frameCacheDir, { recursive: true });
    const hash = crypto.createHash('sha256').update(ass).digest('hex').slice(0, 16);
    const assPath = path.join(this.frameCacheDir, `scene_${hash}.ass`);
    await fs.writeFile(assPath, ass, 'utf8');
    return assPath;
  }

  _stickmanDraw({ width, height, skin, headR, pose, alpha }) {
    // Torso anchored at center; limbs drawn as thin boxes (drawbox cannot
    // rotate, so limb direction is approximated by endpoint boxes — a
    // stylized "motion trail" look).
    const cx = Math.round(width * 0.5);
    const cy = Math.round(height * 0.42);
    const torsoLen = headR * 3;
    const limbLen = headR * 2.2;
    const rad = (deg) => (deg * Math.PI) / 180;
    const boxes = [];
    const pushBox = (x, y, w, h, color) => {
      boxes.push(`drawbox=x=${Math.max(0, Math.round(x))}:y=${Math.max(0, Math.round(y))}:w=${Math.max(2, Math.round(w))}:h=${Math.max(2, Math.round(h))}:color=${color}:t=fill`);
    };
    // Head
    pushBox(cx - headR, cy - headR * 2, headR * 2, headR * 2, `${skin}@${alpha}`);
    // Torso
    pushBox(cx - 6, cy, 12, torsoLen, `${skin}@${alpha}`);
    // Arms from shoulder (cy) using pose angles
    for (const [key, dir] of [['larm', -1], ['rarm', 1]]) {
      const angle = rad(pose[key] || 0);
      const ax = cx + dir * Math.sin(angle) * limbLen;
      const ay = cy + Math.cos(angle) * limbLen * 0.6;
      pushBox(ax - 4, ay - 4, 8, 8, `${skin}@${alpha}`);
      pushBox(Math.min(cx, ax) - 4, cy, Math.abs(ax - cx) + 8, 8, `${skin}@${Math.min(0.5, alpha * 0.6)}`);
    }
    // Legs from hip (cy + torsoLen)
    const hipY = cy + torsoLen;
    for (const [key, dir] of [['lleg', -1], ['rleg', 1]]) {
      const angle = rad(pose[key] || 0);
      const lx = cx + dir * Math.sin(angle) * limbLen;
      const ly = hipY + Math.cos(angle) * limbLen * 0.7;
      pushBox(Math.min(cx, lx) - 4, hipY, Math.abs(lx - cx) + 8, 8, `${skin}@${Math.min(0.5, alpha * 0.6)}`);
      pushBox(lx - 5, ly - 5, 10, 10, `${skin}@${alpha}`);
    }
    return boxes.join(', ');
  }

  _normalizePose(pose) {
    const clamp = (v) => Math.max(-80, Math.min(80, Number(v) || 0));
    return { larm: clamp(pose.larm), rarm: clamp(pose.rarm), lleg: clamp(pose.lleg), rleg: clamp(pose.rleg) };
  }

  _ffmpegColor(hex) {
    return String(hex || '#ffffff').replace('#', '0x');
  }

  _assColor(hex) {
    // ASS colors are &HAABBGGRR
    const clean = String(hex || '#ffffff').replace('#', '').padEnd(6, '0').slice(0, 6);
    const r = clean.slice(0, 2);
    const g = clean.slice(2, 4);
    const b = clean.slice(4, 6);
    return `&H00${b}${g}${r}`.toUpperCase();
  }

  _assTime(seconds) {
    const s = Math.max(0, Number(seconds) || 0);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60);
    const cs = Math.round((s - Math.floor(s)) * 100);
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(Math.min(99, cs)).padStart(2, '0')}`;
  }

  _escapeAssText(text) {
    return String(text).replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\n/g, ' ');
  }

  _buildAssBurnFilter(assPath) {
    const escaped = String(assPath).replace(/\\/g, '\\').replace(/'/g, "\\'").replace(/:/g, '\\:');
    return `ass='${escaped}'`;
  }
}

module.exports = {
  EngineRegistry,
  ENGINES,
  SCENE_TYPE_ENGINE_MATRIX,
  DETERMINISM_PATTERNS,
  mulberry32
};
