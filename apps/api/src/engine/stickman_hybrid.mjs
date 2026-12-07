import { ModeHarness } from '../harness/contract.mjs';
import { StickmanEngine } from './stickman_code.mjs';

// Stickman Hybrid engine: the same stick-figure cast over generated or
// stock backdrops with 3D-set flourishes.
export class StickmanHybridEngine extends StickmanEngine {
  static id = 'stickman_hybrid';
  static modeId = 'stickman_hybrid';
  static engineId = 'svg';
  static label = 'Stickman over backdrops';
  static stagePlan() {
    // same skeleton as stickman_code; backdrops can come from an image
    // provider when bound (stock-only gate applies).
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'svg_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
}
