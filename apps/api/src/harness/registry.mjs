// Harness registry — compat shim. The harness now lives inside each
// mode's engine (src/engine/<mode>.mjs, one engine per mode). This module
// keeps the old import path (pipeline/runner, routes) working.

import { getEngineClass, getEngineForMode, listEngineModes } from '../engine/index.mjs';

export function getHarnessClass(harnessId) {
  return getEngineClass(harnessId);
}

export function listHarnessesForMode(modeId) {
  const engine = getEngineForMode(modeId);
  return engine ? [engine.id] : [];
}

export { listEngineModes, getEngineForMode, getEngineClass };
