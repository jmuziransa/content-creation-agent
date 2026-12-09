import path from 'node:path';
import { ModeHarness } from '../../apps/api/src/harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageConcat, stageFinalize
} from '../../apps/api/src/pipeline/stages.mjs';
import { stickmanSvgFor, framesStage } from '../_shared/index.mjs';
import { shotsFramesStage } from './shots_frames.mjs';

// Stickman engine — ONE mode, TWO render styles (user spec):
//   variant 2d: animated shots — word-timed clock, characters acting over
//               local time, camera takes with push, gates before render
//               (the animated-shorts-kit engine model, see docs/CLOCK_MODEL.md)
//   variant 3d: stick-figure cast inside saturated 3D sets (Blender/EEVEE
//               when installed, SVG-depth fallback otherwise)
// The variant is chosen per video (channel default lives in
// channel.settings.stickman_variant) — switching it never changes the mode.
export class StickmanEngine extends ModeHarness {
  static id = 'stickman';
  static modeId = 'stickman';
  static engineId = 'svg';
  static label = 'Stick-figure cast — 2D or 3D sets';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'svg_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    // variant selection: per-video override → channel default → 2d
    const variant = ctx?.channel?.settings?.stickman_variant
      || ctx?.overrides?.stickman_variant
      || '2d';
    if (stage === 'svg_frames') {
      ctx.variant = variant; // recorded on the production for reproducibility
      // 2d renders animated shots from the clock; 3d keeps the depth-set
      // ken-burns route. The animated stage also uses the stills path as
      // its own guard fallback (narration > 75s).
      const stillsStage = framesStage({ buildSvg: stickmanSvgFor, motion: variant === '3d' ? 'kenburns-depth' : 'kenburns' });
      if (variant === '2d') {
        ctx.captionStyle = 'hardswap'; // word-timed hard-swap captions (kit style)
        return shotsFramesStage(ctx, { fallbackStage: stillsStage });
      }
      return stillsStage(ctx);
    }
    if (stage === 'concat') {
      const { concatSegments, mixAudio } = await import('../../apps/api/src/engines/ffmpeg.mjs');
      ctx.videoPath = path.join(ctx.dirs.run, 'visual.mp4');
      await concatSegments({ segmentFiles: ctx.script.scenes.map(s => s.segment_path).filter(Boolean), out: ctx.videoPath });
      const mixedAudio = path.join(ctx.dirs.run, 'audio_final.m4a');
      await mixAudio({ narration: ctx.narrationPath, music: ctx.bgmPath, out: mixedAudio, masterLufs: -14 });
      ctx.finalAudioPath = mixedAudio;
      return ctx;
    }
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan,
      captions: stageCaptions, finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`stickman: unknown stage ${stage}`);
    return fn(ctx);
  }
}
