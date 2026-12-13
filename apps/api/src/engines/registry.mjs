// Engine registry — one engine per mode (the mode IS the engine). Since the
// harness restructure the engines live in /harnesses/<mode>/engine.mjs at
// the repo root (each with its own README.md + AGENTS.md + sounds + effects).
// Old harness/mode ids from before the restructure resolve through ALIASES
// so existing channels keep running.
//
// Audit BE-19: this file used to live at `src/engine/index.mjs`, one letter
// away from `src/engines/`, which held a DIFFERENT registry (render-backend
// availability). Two directories named "engine" and "engines" is how a
// future change lands in the wrong file. The layout is now explicit:
//
//   src/engines/registry.mjs    — this file: mode → engine class
//   src/engines/availability.mjs — is the render backend installed?
//   src/media/*.mjs              — ffmpeg / captions / svg helpers
//
// `src/engines/availability.mjs` answers "can this machine render?";
// this file answers "which class renders this mode?". They are not the
// same question and they never share a name.

import { StockSlideshowEngine } from '../../../../harnesses/stock_slideshow/engine.mjs';
import { AiImageSlideshowEngine } from '../../../../harnesses/ai_image_slideshow/engine.mjs';
import { StickmanEngine } from '../../../../harnesses/stickman/engine.mjs';
import { AnimationsEngine } from '../../../../harnesses/animations/engine.mjs';
import { ScreenDemoEngine } from '../../../../harnesses/screen_demo/engine.mjs';
import { KineticEngine } from '../../../../harnesses/kinetic/engine.mjs';
import { AiVideoEngine } from '../../../../harnesses/b_roll/engine.mjs';
import { ProgrammaticEngine } from '../../../../harnesses/programmatic/engine.mjs';
import { ClipsEngine } from '../../../../harnesses/clips/engine.mjs';

const ENGINES = [
  StockSlideshowEngine, AiImageSlideshowEngine, StickmanEngine,
  AnimationsEngine, ScreenDemoEngine, KineticEngine, AiVideoEngine,
  ProgrammaticEngine, ClipsEngine
];

// pre-restructure harness ids AND old mode ids → the engine that replaced
// them (removed modes map onto their closest surviving engine):
//   hybrid → stock_slideshow, ai_video → b_roll, stickman_code/_hybrid →
//   stickman, satisfying_process → b_roll, ambient_loop → stock_slideshow,
//   paper_explainer → programmatic.
const ALIASES = {
  slideshow_ffmpeg: 'stock_slideshow',
  ai_slideshow_ffmpeg: 'ai_image_slideshow',
  hybrid_ffmpeg: 'stock_slideshow',
  ai_video_stitch: 'b_roll',
  kinetic_captions: 'kinetic',
  screen_capture: 'screen_demo',
  stickman_svg: 'stickman',
  stickman_remotion: 'stickman',
  stickman_blender: 'stickman',
  stickman_hybrid_svg: 'stickman',
  process_ffmpeg: 'b_roll',
  ambient_ffmpeg: 'stock_slideshow',
  programmatic_remotion: 'programmatic',
  programmatic_manim: 'programmatic',
  programmatic_blender: 'programmatic',
  manim_explainer: 'programmatic',
  // old mode ids (channels created before the consolidation)
  hybrid: 'stock_slideshow',
  ai_video: 'b_roll',
  stickman_code: 'stickman',
  stickman_hybrid: 'stickman',
  satisfying_process: 'b_roll',
  ambient_loop: 'stock_slideshow',
  paper_explainer: 'programmatic'
};

const byId = new Map(ENGINES.map(E => [E.id, E]));

export function getEngineClass(engineId) {
  if (byId.has(engineId)) return byId.get(engineId);
  const aliased = ALIASES[engineId];
  return aliased ? byId.get(aliased) || null : null;
}

export function getEngineForMode(modeId) {
  return byId.get(modeId) || getEngineClass(modeId) || null;
}

export function listEngineModes() {
  return ENGINES.map(E => ({ mode: E.modeId, engine: E.id, renderEngine: E.engineId, label: E.label }));
}
