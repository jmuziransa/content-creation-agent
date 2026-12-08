import { ModeHarness } from '../../apps/api/src/harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageConcat, stageFinalize
} from '../../apps/api/src/pipeline/stages.mjs';

// Programmatic engine: code-rendered scenes — deterministic, reproducible
// motion design. Requires the Remotion renderer, which is not installed in
// this build; the engine fails honestly instead of faking output.
export class ProgrammaticEngine extends ModeHarness {
  static id = 'programmatic';
  static modeId = 'programmatic';
  static engineId = 'remotion';
  static label = 'Remotion code-rendered scenes';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'engine_compile', 'engine_render', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'engine_compile' || stage === 'engine_render') {
      throw new Error('Remotion engine is not installed. Install @remotion/renderer and configure the programmatic scene bundle to use this mode.');
    }
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan, concat: stageConcat,
      captions: stageCaptions, finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`programmatic: unknown stage ${stage}`);
    return fn(ctx);
  }
}
