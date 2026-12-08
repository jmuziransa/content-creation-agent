import { ModeHarness } from '../../apps/api/src/harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageKenburns, stageConcat, stageImageGen, stageFinalize
} from '../../apps/api/src/pipeline/stages.mjs';

// AI-Image Slideshow engine: generated stills with motion.
export class AiImageSlideshowEngine extends ModeHarness {
  static id = 'ai_image_slideshow';
  static modeId = 'ai_image_slideshow';
  static engineId = 'ffmpeg';
  static label = 'AI-generated stills with motion';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'image_gen', 'kenburns', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan, image_gen: stageImageGen,
      kenburns: stageKenburns, concat: stageConcat, captions: stageCaptions,
      finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`ai_image_slideshow: unknown stage ${stage}`);
    return fn(ctx);
  }
}
