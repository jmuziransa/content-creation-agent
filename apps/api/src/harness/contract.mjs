// Harness contract (plan §5.4). Every harness implements:
//   static id / modeId / engineId
//   static requirements() — capability list
//   static validateSetup({ channel, providers, engine }) → { ok, missing, warnings }
//   static stagePlan({ channel, format }) — ordered stage names
//   async execute(stage, ctx) — per-stage work (delegates to shared stages)
//   async qa(ctx) — mode-specific checks (folded into the qa stage)
import { requiredCapabilities } from '../domain/modes/manifests.mjs';
import { engineStatus } from '../engines/availability.mjs';

export class ModeHarness {
  static id = 'base';
  static modeId = null;
  static engineId = null;

  static requirements() {
    return requiredCapabilities(this.modeId);
  }

  static validateSetup({ providers = {}, engineId }) {
    const missing = [];
    for (const cap of this.requirements()) {
      if (!providers[cap]) missing.push(cap);
    }
    const warnings = [];
    const engine = engineStatus(engineId || this.engineId);
    if (!engine.available) warnings.push(`engine "${engine.label}" is not installed`);
    return { ok: missing.length === 0 && engine.available, missing, warnings };
  }

  static stagePlan() { throw new Error('stagePlan not implemented'); }

  async execute(stage, ctx) { // eslint-disable-line no-unused-vars
    throw new Error('execute not implemented');
  }
}
