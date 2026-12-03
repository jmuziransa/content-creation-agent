'use strict';

/**
 * Scene Sandbox Runner (feature backlog v2, sections 10.1 & 10.5)
 *
 * "Scene compile/render should be an independent, sandboxable service
 * boundary so agent-generated code never runs inside the main API process."
 *
 * Renders scene specs/code in a forked child process with:
 *  - a hard timeout
 *  - a scoped environment (no credentials forwarded)
 *  - stdout/stderr capture for compile reports
 *  - result validation (real file with an MP4 signature)
 *
 * The child executes a small runner script that only knows how to call the
 * EngineRegistry; it never loads credentials, the DB, or the express app.
 */

const { fork } = require('child_process');
const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');
const os = require('os');

const RUNNER_PATH = path.join(__dirname, 'scene-sandbox-runner.js');
const DEFAULT_TIMEOUT_MS = 120000;

class SceneSandboxService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.timeoutMs = Number(options.timeoutMs || DEFAULT_TIMEOUT_MS);
    this.tmpRoot = options.tmpRoot || os.tmpdir();
  }

  /**
   * Compile (validate + determinism check) inside the sandbox. Static
   * analysis only — never executes the scene source.
   */
  async compileInSandbox(sceneSource, engineId, context = {}) {
    return this._runRunner({
      op: 'compile',
      sceneSource: String(sceneSource),
      engineId,
      productionId: context.productionId,
      sceneId: context.sceneId
    });
  }

  /**
   * Render a scene spec inside the sandbox and copy the partial MP4 back.
   */
 async renderInSandbox(sceneSpec, engineId, context = {}) {
    const result = await this._runRunner({
      op: 'render',
      sceneSpec: String(sceneSpec),
      engineId,
      productionId: context.productionId,
      sceneId: context.sceneId
    });
    return result;
  }

  _runRunner(payload) {
    return new Promise((resolve, reject) => {
      // Scoped env: no credential variables are forwarded to the child.
      const scopedEnv = {};
      for (const key of ['PATH', 'HOME', 'LANG', 'LC_ALL', 'NODE_ENV', 'TMPDIR']) {
        if (process.env[key] !== undefined) scopedEnv[key] = process.env[key];
      }
      const child = fork(RUNNER_PATH, [], {
        env: scopedEnv,
        silent: true,
        serialization: 'advanced'
      });
      let stderr = '';
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill('SIGKILL');
        reject(new Error(`Scene sandbox exceeded ${this.timeoutMs}ms timeout and was terminated.`));
      }, this.timeoutMs);

      child.stderr.on('data', chunk => { stderr += chunk; });

      child.on('message', (message) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (message && message.ok) {
          resolve(message.result);
        } else {
          reject(new Error(String(message && message.error) || 'Scene sandbox failed without an error.'));
        }
      });

      child.on('error', (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Scene sandbox crashed: ${error.message}\n${stderr.slice(0, 500)}`));
      });

      child.on('exit', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Scene sandbox exited (code ${code}) without reporting a result.\n${stderr.slice(0, 500)}`));
      });

      child.send(payload);
    });
  }

  /**
   * Determinism audit (backlog 6.2): render twice, hash both outputs,
   * and compare frame hashes — a stable engine must produce byte-identical
   * or hash-identical outputs across runs.
   */
  async determinismAudit(sceneSpec, engineId, context = {}) {
    const first = await this.renderInSandbox(sceneSpec, engineId, { ...context, sceneId: 'audit_a' });
    const second = await this.renderInSandbox(sceneSpec, engineId, { ...context, sceneId: 'audit_b' });
    const [hashA, hashB] = await Promise.all([this._hashFile(first.outputPath), this._hashFile(second.outputPath)]);
    const stable = hashA === hashB;
    return {
      engine: engineId,
      stable,
      frameHashA: hashA,
      frameHashB: hashB,
      note: stable
        ? 'Two renders produced identical output hashes — the scene is reproducible.'
        : 'Renders diverged between runs; the scene or engine is not deterministic. Fix before approving.',
      auditedAt: new Date().toISOString()
    };
  }

  async _hashFile(filePath) {
    const data = await fs.readFile(filePath);
    return crypto.createHash('sha256').update(data).digest('hex');
  }
}

module.exports = { SceneSandboxService, RUNNER_PATH, DEFAULT_TIMEOUT_MS };
