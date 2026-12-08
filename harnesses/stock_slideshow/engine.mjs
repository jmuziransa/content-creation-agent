import { ModeHarness } from '../../apps/api/src/harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageStockSearch, stageKenburns, stageConcat, stageFinalize
} from '../../apps/api/src/pipeline/stages.mjs';

// Stock Slideshow engine: internet-searched stock stills (or procedural
// art when offline) with Ken Burns motion — the always-renders free path.
export class StockSlideshowEngine extends ModeHarness {
  static id = 'stock_slideshow';
  static modeId = 'stock_slideshow';
  static engineId = 'ffmpeg';
  static label = 'Stock stills + Ken Burns motion';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'stock_search', 'kenburns', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan, stock_search: stageStockSearch,
      kenburns: stageKenburns, concat: stageConcat, captions: stageCaptions,
      finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`stock_slideshow: unknown stage ${stage}`);
    return fn(ctx);
  }
}
