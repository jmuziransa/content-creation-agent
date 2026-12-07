import { ModeHarness } from '../harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageConcat, stageFinalize
} from '../pipeline/stages.mjs';

// Paper Explainer engine: hand-drawn-style animated diagrams. Requires
// Manim (Python), which is not installed in this build; fails honestly.
export class PaperExplainerEngine extends ModeHarness {
  static id = 'paper_explainer';
  static modeId = 'paper_explainer';
  static engineId = 'manim';
  static label = 'Manim hand-drawn diagrams';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'manim_scenes', 'manim_render', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'manim_scenes' || stage === 'manim_render') {
      throw new Error('Manim engine is not installed (pip install manim). Required for paper-explainer mode.');
    }
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan, concat: stageConcat,
      captions: stageCaptions, finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`paper_explainer: unknown stage ${stage}`);
    return fn(ctx);
  }
}
