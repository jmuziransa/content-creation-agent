import { ModeHarness } from '../harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageConcat, stageFinalize
} from '../pipeline/stages.mjs';
import { processSvgFor, framesStage } from './_shared.mjs';

// Satisfying Process engine: mesmerizing process loops — the visual is the
// transformation.
export class SatisfyingProcessEngine extends ModeHarness {
  static id = 'satisfying_process';
  static modeId = 'satisfying_process';
  static engineId = 'ffmpeg';
  static label = 'Process-loop motion';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'process_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan,
      process_frames: framesStage({ buildSvg: processSvgFor, motion: 'kenburns' }),
      concat: stageConcat, captions: stageCaptions, finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`satisfying_process: unknown stage ${stage}`);
    return fn(ctx);
  }
}
