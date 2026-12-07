// Engine registry — one engine per mode (the mode IS the engine; the
// harness lives inside the engine file). Old harness ids from before the
// restructure resolve through ALIASES so existing channels keep running.

import { StockSlideshowEngine } from './stock_slideshow.mjs';
import { AiImageSlideshowEngine } from './ai_image_slideshow.mjs';
import { HybridEngine } from './hybrid.mjs';
import { AiVideoEngine } from './ai_video.mjs';
import { KineticEngine } from './kinetic.mjs';
import { ScreenDemoEngine } from './screen_demo.mjs';
import { StickmanEngine } from './stickman_code.mjs';
import { StickmanHybridEngine } from './stickman_hybrid.mjs';
import { SatisfyingProcessEngine } from './satisfying_process.mjs';
import { AmbientLoopEngine } from './ambient_loop.mjs';
import { ProgrammaticEngine } from './programmatic.mjs';
import { PaperExplainerEngine } from './paper_explainer.mjs';

const ENGINES = [
  StockSlideshowEngine, AiImageSlideshowEngine, HybridEngine, AiVideoEngine,
  KineticEngine, ScreenDemoEngine, StickmanEngine, StickmanHybridEngine,
  SatisfyingProcessEngine, AmbientLoopEngine, ProgrammaticEngine, PaperExplainerEngine
];

// pre-restructure harness ids → the mode engine that replaced them
const ALIASES = {
  slideshow_ffmpeg: 'stock_slideshow',
  ai_slideshow_ffmpeg: 'ai_image_slideshow',
  hybrid_ffmpeg: 'hybrid',
  ai_video_stitch: 'ai_video',
  kinetic_captions: 'kinetic',
  screen_capture: 'screen_demo',
  stickman_svg: 'stickman_code',
  stickman_remotion: 'stickman_code',
  stickman_blender: 'stickman_code',
  stickman_hybrid_svg: 'stickman_hybrid',
  process_ffmpeg: 'satisfying_process',
  ambient_ffmpeg: 'ambient_loop',
  programmatic_remotion: 'programmatic',
  programmatic_manim: 'programmatic',
  programmatic_blender: 'programmatic',
  manim_explainer: 'paper_explainer'
};

const byId = new Map(ENGINES.map(E => [E.id, E]));

export function getEngineClass(engineId) {
  if (byId.has(engineId)) return byId.get(engineId);
  const aliased = ALIASES[engineId];
  return aliased ? byId.get(aliased) || null : null;
}

export function getEngineForMode(modeId) {
  return byId.get(modeId) || null;
}

export function listEngineModes() {
  return ENGINES.map(E => ({ mode: E.modeId, engine: E.id, renderEngine: E.engineId, label: E.label }));
}
