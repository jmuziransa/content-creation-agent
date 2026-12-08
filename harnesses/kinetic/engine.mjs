import { ModeHarness } from '../../apps/api/src/harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageConcat, stageFinalize
} from '../../apps/api/src/pipeline/stages.mjs';
import { kineticSvgFor, framesStage } from '../_shared/index.mjs';

// Kinetic Captions engine: bold word-by-word typography — text is the
// visual. No images, no video, structurally.
export class KineticEngine extends ModeHarness {
  static id = 'kinetic';
  static modeId = 'kinetic';
  static engineId = 'ffmpeg';
  static label = 'Word-by-word typography';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'kinetic_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan,
      kinetic_frames: framesStage({ buildSvg: kineticSvgFor }),
      concat: stageConcat, captions: stageCaptions, finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`kinetic: unknown stage ${stage}`);
    return fn(ctx);
  }
}
