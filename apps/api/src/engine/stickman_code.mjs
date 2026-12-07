import { ModeHarness } from '../harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageConcat, stageFinalize
} from '../pipeline/stages.mjs';
import { stickmanSvgFor, framesStage } from './_shared.mjs';

// Stickman engine: cast of stick-figure characters acting out the script.
// Images and video are structurally absent.
export class StickmanEngine extends ModeHarness {
  static id = 'stickman_code';
  static modeId = 'stickman_code';
  static engineId = 'svg';
  static label = 'SVG stick-figure animation';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'svg_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan,
      svg_frames: framesStage({ buildSvg: stickmanSvgFor, motion: 'kenburns' }),
      concat: stageConcat, captions: stageCaptions, finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`stickman_code: unknown stage ${stage}`);
    return fn(ctx);
  }
}
