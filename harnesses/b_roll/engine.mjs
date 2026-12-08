import path from 'node:path';
import { ModeHarness } from '../../apps/api/src/harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageConcat, stageBroll, stageFinalize
} from '../../apps/api/src/pipeline/stages.mjs';

// B-roll Clips engine: small related video clips play while the narration
// runs (b-roll). Stock clip sources (Pexels / Wikimedia Commons) keep it
// working for free; a bound AI video provider replaces the clip source
// once its adapter is wired.
export class AiVideoEngine extends ModeHarness {
  static id = 'b_roll';
  static modeId = 'b_roll';
  static engineId = 'ffmpeg';
  static label = 'B-roll video clips under narration';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'broll_search', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'broll_search') return stageBroll(ctx, {});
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
      voice: stageVoice, scene_plan: stageScenePlan, captions: stageCaptions,
      finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`b_roll: unknown stage ${stage}`);
    return fn(ctx);
  }
}
