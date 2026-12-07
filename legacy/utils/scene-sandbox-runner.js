'use strict';

/**
 * Scene sandbox child runner — executed via fork() by SceneSandboxService.
 * This file must stay self-contained: it loads only the EngineRegistry
 * (never credentials, never the database, never the express app) and
 * responds to a single message with a single result message.
 */

const path = require('path');

process.on('message', async (payload) => {
  try {
    const { EngineRegistry } = require(path.join(__dirname, 'engine-registry.js'));
    const registry = new EngineRegistry({ db: null });
    let result;
    if (payload.op === 'compile') {
      result = await registry.compileScene(payload.sceneSource, payload.engineId, {
        productionId: payload.productionId || 'sandbox',
        sceneId: payload.sceneId || 'sandbox_scene',
        requireDeterminism: payload.requireDeterminism !== false
      });
    } else if (payload.op === 'render') {
      const compileReport = await registry.compileScene(payload.sceneSpec, payload.engineId || 'ffmpeg-kinetic', {
        productionId: payload.productionId || 'sandbox',
        sceneId: payload.sceneId || 'sandbox_scene'
      });
      if (compileReport.rejected) {
        process.send({ ok: false, error: 'Scene rejected at compile time (determinism violations).' });
        return;
      }
      result = await registry.renderScene(compileReport, {
        productionId: payload.productionId || 'sandbox',
        sceneId: payload.sceneId || 'sandbox_scene'
      });
    } else {
      process.send({ ok: false, error: `Unknown sandbox operation: ${payload.op}` });
      return;
    }
    process.send({ ok: true, result });
  } catch (error) {
    process.send({ ok: false, error: String(error && error.message) });
  }
});
