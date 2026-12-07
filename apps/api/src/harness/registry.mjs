import path from 'node:path';
import fs from 'node:fs';
import { ModeHarness } from './contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageStockSearch, stageImageGen,
  stageKenburns, stageConcat, stageFinalize, makeCtx, recordCost
} from '../pipeline/stages.mjs';
import { ensureDir, resolutionFor, staticSegment } from '../engines/ffmpeg.mjs';
import { buildSceneSvg, buildKineticSvg, buildProcessSvg, buildAmbientSvg, rasterizeSvg } from '../engines/svg.mjs';
import { directScene, KINETIC_STYLE } from '@content-creation-agent/style-engines';

// ── Harness registry (plan §5): 12 modes → harnesses → engines ─────────
// Each harness declares its stage plan; the runner executes stages with
// checkpoints. Free harnesses render real MP4s with zero paid calls.

const SHARED = {
  plan: stagePlan,
  script: stageScript,
  packaging: stagePackaging,
  voice: stageVoice,
  scene_plan: stageScenePlan,
  captions: stageCaptions,
  qa: stageQA,
  stock_search: stageStockSearch,
  kenburns: stageKenburns,
  concat: stageConcat
};

// Frame-based visual stage factory: renders one SVG/PNG per scene, then
// encodes each to a segment (static motion) — used by stickman, kinetic,
// process, ambient.
function framesStage({ buildSvg, motion = 'static' }) {
  return async function stageFrames(ctx) {
    const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
    const imgDir = path.join(ctx.dirs.run, 'frames');
    const segDir = path.join(ctx.dirs.run, 'seg');
    ensureDir(imgDir); ensureDir(segDir);
    ctx.segments = [];
    for (let i = 0; i < ctx.script.scenes.length; i++) {
      const scene = ctx.script.scenes[i];
      const svg = buildSvg(ctx, scene, i, { width, height });
      const framePath = path.join(imgDir, `frame_${String(i).padStart(3, '0')}.png`);
      await rasterizeSvg(svg, framePath, { width, height });
      scene.visual = { path: framePath, license: 'Locally rendered frame (no third-party rights)', source: 'local-render' };
      const segPath = path.join(segDir, `seg_${String(i).padStart(3, '0')}.mp4`);
      if (motion === 'kenburns') {
        const { kenburnsSegment } = await import('../engines/ffmpeg.mjs');
        await kenburnsSegment({ image: framePath, durationSeconds: scene.duration_seconds, width, height, out: segPath, transitionSeed: i });
      } else {
        await staticSegment({ image: framePath, durationSeconds: scene.duration_seconds, width, height, out: segPath });
      }
      scene.segment_path = segPath;
      ctx.segments.push(segPath);
    }
    return ctx;
  };
}

// Stickman scene direction: the cast comes from the measured style kit
// (RicksClips RULEBOOK language — poses, moods, hats, crowding rules).
function stickmanSvgFor(ctx, scene, i, { width, height }) {
  const palettes = [
    ['#f4e9d6', '#e0c9a6', '#c9a566'], ['#e8f0e4', '#c7d9c0', '#a4b98f'],
    ['#f0e4ec', '#dcc4d6', '#c9a0ba'], ['#e4ecf0', '#c0d0d9', '#93aab8']
  ];
  const pal = palettes[i % palettes.length];
  const direction = directScene(scene, i);
  return buildSceneSvg({
    width, height,
    spec: {
      bg: [pal[0], pal[1]],
      ground: pal[2],
      cast: direction.cast,
      caption: scene.on_screen,
      kicker: direction.kicker
    }
  });
}

function kineticSvgFor(ctx, scene, i, { width, height }) {
  const words = String(scene.narration || '').split(/\s+/).filter(Boolean);
  const word = (scene.on_screen || words.slice(0, 2).join(' ') || '...').toUpperCase();
  return buildKineticSvg({ width, height, word, phrase: words.slice(0, 6).join(' '), progress: 0.5 });
}

function processSvgFor(ctx, scene, i, { width, height }) {
  const palettes = [
    ['#1c180d', '#35322d', '#ccff00'], ['#0f1512', '#1d2b25', '#8fd48a'],
    ['#170f14', '#2b1d2b', '#e0a531'], ['#10141c', '#1d2733', '#7ab5d4']
  ];
  const pal = palettes[i % palettes.length];
  return buildProcessSvg({ width, height, stage: i, palette: pal });
}

function ambientSvgFor(ctx, scene, i, { width, height }) {
  const palettes = [
    ['#2b2119', '#110e08', '#4d4a46'], ['#1d2b25', '#0f1512', '#35322d'], ['#2b1d1d', '#170f0f', '#4d3a3a']
  ];
  return buildAmbientSvg({ width, height, palette: palettes[i % palettes.length], seed: i });
}

// ── Individual harnesses ────────────────────────────────────────────────
class StockSlideshowHarness extends ModeHarness {
  static id = 'slideshow_ffmpeg';
  static modeId = 'stock_slideshow';
  static engineId = 'ffmpeg';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'stock_search', 'kenburns', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = { ...SHARED, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`stock_slideshow: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class AiImageSlideshowHarness extends ModeHarness {
  static id = 'ai_slideshow_ffmpeg';
  static modeId = 'ai_image_slideshow';
  static engineId = 'ffmpeg';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'image_gen', 'kenburns', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = { ...SHARED, image_gen: stageImageGen, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`ai_image_slideshow: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class HybridHarness extends ModeHarness {
  static id = 'hybrid_ffmpeg';
  static modeId = 'hybrid';
  static engineId = 'ffmpeg';
  static stagePlan() {
    // Hybrid mixes stock and AI inserts per scene deterministically
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'stock_search', 'image_gen', 'kenburns', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const hybridGen = async c => {
      // only even scenes get AI inserts; odd scenes keep their stock still
      const original = c.script.scenes.map(s => ({ ...s }));
      const evenScenes = original.filter((_, i) => i % 2 === 0);
      if (evenScenes.length) {
        const sub = await stageImageGen({ ...c, script: { ...c.script, scenes: evenScenes } });
        const aiPaths = evenScenes.map(s => s.visual);
        c.script.scenes = original.map((s, i) => (i % 2 === 0 && aiPaths[i / 2] ? { ...s, visual: aiPaths[i / 2] } : s));
      }
      return c;
    };
    const fn = { ...SHARED, image_gen: hybridGen, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`hybrid: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class AiVideoHarness extends ModeHarness {
  static id = 'ai_video_stitch';
  static modeId = 'ai_video';
  static engineId = 'ffmpeg';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'video_gen', 'stitch', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'video_gen') {
      const p = ctx.providers.video;
      if (!p) throw new Error('This mode requires an AI video provider (Seedance / MiniMax / Kling / Wan / Gemini Omni). None is configured.');
      throw new Error(`AI video provider "${p.providerId}" adapter is not wired in this build — configure the channel with a free mode (stock, kinetic, stickman) or wire the provider adapter.`);
    }
    if (stage === 'stitch') return stageConcat(ctx);
    const fn = { ...SHARED, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`ai_video: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class KineticHarness extends ModeHarness {
  static id = 'kinetic_captions';
  static modeId = 'kinetic';
  static engineId = 'ffmpeg';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'kinetic_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = {
      ...SHARED,
      kinetic_frames: framesStage({ buildSvg: kineticSvgFor }),
      concat: stageConcat,
      finalize: stageFinalize
    }[stage];
    if (!fn) throw new Error(`kinetic: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class ScreenDemoHarness extends ModeHarness {
  static id = 'screen_capture';
  static modeId = 'screen_demo';
  static engineId = 'playwright';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'capture_plan', 'playwright_capture', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'capture_plan' || stage === 'playwright_capture') {
      throw new Error('Playwright Chromium is not installed on this machine. Install it (npx playwright install chromium) to use screen-demo mode.');
    }
    const fn = { ...SHARED, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`screen_demo: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class StickmanSvgHarness extends ModeHarness {
  static id = 'stickman_svg';
  static modeId = 'stickman_code';
  static engineId = 'svg';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'svg_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = {
      ...SHARED,
      svg_frames: framesStage({ buildSvg: stickmanSvgFor, motion: 'kenburns' }),
      concat: stageConcat,
      finalize: stageFinalize
    }[stage];
    if (!fn) throw new Error(`stickman_code: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class StickmanHybridHarness extends StickmanSvgHarness {
  static id = 'stickman_hybrid_svg';
  static modeId = 'stickman_hybrid';
  static engineId = 'svg';
  static stagePlan() {
    // same skeleton as stickman_code; backdrops can come from image provider when bound
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'svg_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
}

class SatisfyingProcessHarness extends ModeHarness {
  static id = 'process_ffmpeg';
  static modeId = 'satisfying_process';
  static engineId = 'ffmpeg';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'process_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = {
      ...SHARED,
      process_frames: framesStage({ buildSvg: processSvgFor, motion: 'kenburns' }),
      concat: stageConcat,
      finalize: stageFinalize
    }[stage];
    if (!fn) throw new Error(`satisfying_process: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class AmbientLoopHarness extends ModeHarness {
  static id = 'ambient_ffmpeg';
  static modeId = 'ambient_loop';
  static engineId = 'ffmpeg';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'ambient_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = {
      ...SHARED,
      ambient_frames: framesStage({ buildSvg: ambientSvgFor, motion: 'kenburns' }),
      concat: stageConcat,
      finalize: stageFinalize
    }[stage];
    if (!fn) throw new Error(`ambient_loop: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class ProgrammaticRemotionHarness extends ModeHarness {
  static id = 'programmatic_remotion';
  static modeId = 'programmatic';
  static engineId = 'remotion';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'engine_compile', 'engine_render', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'engine_compile' || stage === 'engine_render') {
      throw new Error('Remotion engine is not installed. Install @remotion/renderer and configure the programmatic scene bundle to use this mode.');
    }
    const fn = { ...SHARED, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`programmatic: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class ManimExplainerHarness extends ModeHarness {
  static id = 'manim_explainer';
  static modeId = 'paper_explainer';
  static engineId = 'manim';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'manim_scenes', 'manim_render', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'manim_scenes' || stage === 'manim_render') {
      throw new Error('Manim engine is not installed (pip install manim). Required for paper-explainer mode.');
    }
    const fn = { ...SHARED, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`paper_explainer: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class StickmanRemotionHarness extends ModeHarness {
  static id = 'stickman_remotion';
  static modeId = 'stickman_code';
  static engineId = 'remotion';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'engine_compile', 'engine_render', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'engine_compile' || stage === 'engine_render') {
      throw new Error('Remotion engine is not installed. Install @remotion/renderer and a scene bundle to use the stickman-remotion harness — or use the free stickman_svg harness.');
    }
    const fn = { ...SHARED, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`stickman_remotion: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class StickmanBlenderHarness extends ModeHarness {
  static id = 'stickman_blender';
  static modeIds = ['stickman_code', 'stickman_hybrid', 'programmatic'];  // blender serves these modes
  static engineId = 'blender';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'blender_scene_build', 'blender_render', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'blender_scene_build' || stage === 'blender_render') {
      throw new Error('Blender engine is not installed (blender.org). Required for the stickman-blender harness — the free stickman_svg harness renders without it.');
    }
    const fn = { ...SHARED, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`stickman_blender: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class ProgrammaticManimHarness extends ModeHarness {
  static id = 'programmatic_manim';
  static modeId = 'programmatic';
  static engineId = 'manim';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'engine_compile', 'engine_render', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'engine_compile' || stage === 'engine_render') {
      throw new Error('Manim engine is not installed (pip install manim). Required for the programmatic-manim harness.');
    }
    const fn = { ...SHARED, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`programmatic_manim: unknown stage ${stage}`);
    return fn(ctx);
  }
}

class ProgrammaticBlenderHarness extends ModeHarness {
  static id = 'programmatic_blender';
  static modeId = 'programmatic';
  static engineId = 'blender';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'blender_scene_build', 'blender_render', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'blender_scene_build' || stage === 'blender_render') {
      throw new Error('Blender engine is not installed (blender.org). Required for the programmatic-blender harness.');
    }
    const fn = { ...SHARED, finalize: stageFinalize }[stage];
    if (!fn) throw new Error(`programmatic_blender: unknown stage ${stage}`);
    return fn(ctx);
  }
}

const HARNESS_CLASSES = [
  StockSlideshowHarness, AiImageSlideshowHarness, HybridHarness, AiVideoHarness,
  KineticHarness, ScreenDemoHarness, StickmanSvgHarness, StickmanRemotionHarness,
  StickmanBlenderHarness, StickmanHybridHarness,
  SatisfyingProcessHarness, AmbientLoopHarness, ProgrammaticRemotionHarness, ProgrammaticManimHarness,
  ProgrammaticBlenderHarness, ManimExplainerHarness
];

const registry = new Map(HARNESS_CLASSES.map(C => [C.id, C]));

export function getHarnessClass(harnessId) {
  return registry.get(harnessId) || null;
}

export function listHarnessesForMode(modeId) {
  return HARNESS_CLASSES.filter(C => C.modeId === modeId || (C.modeIds || []).includes(modeId)).map(C => C.id);
}

export { makeCtx };
