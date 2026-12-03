'use strict';

/**
 * Observability Service (feature backlog v2, section 10.6)
 *
 * - Structured logging per pipeline stage
 * - Per-production cost and time tracking
 * - Health checks for external providers and local renderers
 * - Startup hardware capability probe surfaced as readiness signals
 * - Aggregate render time and failure rate per engine so Format
 *   Performance Intelligence can recommend demotions
 */

const os = require('os');

class ObservabilityService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
    this.engineRegistry = options.engineRegistry || null;
    this.stageTimings = new Map();
  }

  // ---- Pipeline stage tracking ----

  startStage(productionId, stage) {
    this.stageTimings.set(`${productionId}:${stage}`, { startedAt: Date.now() });
  }

  endStage(productionId, stage, error = null) {
    const key = `${productionId}:${stage}`;
    const entry = this.stageTimings.get(key);
    if (!entry) return null;
    this.stageTimings.delete(key);
    const durationMs = Date.now() - entry.startedAt;
    const record = { productionId, stage, durationMs, success: !error, error: error ? String(error).slice(0, 300) : null, at: new Date().toISOString() };
    this.logger.info?.(`[stage] ${stage} ${productionId} ${durationMs}ms ${error ? 'FAILED' : 'ok'}`);
    return record;
  }

  // ---- Health checks ----

  /**
   * Aggregate health snapshot: DB, engines (via engine_stats), hardware,
   * and configured providers from cost journal activity.
   */
  async healthReport() {
    const report = {
      ok: true,
      checks: [],
      generatedAt: new Date().toISOString()
    };
    const addCheck = (id, status, message, details) => {
      report.checks.push({ id, status, message, details });
      if (status === 'fail') report.ok = false;
    };

    if (this.db) {
      try {
        await this.db.getRow('SELECT 1 as ok');
        addCheck('database', 'pass', 'SQLite reachable', null);
      } catch (error) {
        addCheck('database', 'fail', `Database unreachable: ${error.message}`, null);
      }
    }

    if (this.db) {
      try {
        const engineSummary = await this.db.getEngineStatsSummary();
        const weakEngines = engineSummary.filter(e => e.renders >= 3 && e.failureRate > 0.5);
        addCheck('engines', weakEngines.length ? 'warn' : 'pass',
          weakEngines.length ? `Engines with >50% failure rate: ${weakEngines.map(e => e.engine).join(', ')}` : 'All engines healthy',
          engineSummary);
      } catch (error) {
        addCheck('engines', 'warn', `Engine stats unavailable: ${error.message}`, null);
      }
    }

    if (this.engineRegistry) {
      try {
        const hardware = await this.engineRegistry.probeHardware({ force: true });
        const warnings = [];
        if (hardware.ffmpegVersion === 'missing') { warnings.push('FFmpeg missing'); report.ok = false; }
        if ((hardware.freeDiskGB ?? 10) < 2) warnings.push(`low disk: ${hardware.freeDiskGB}GB free`);
        addCheck('hardware', warnings.length ? 'warn' : 'pass',
          `CPU ${hardware.cpuCores} cores / ${hardware.totalMemoryGB}GB RAM / ${hardware.gpu || 'no GPU'} / ffmpeg ${hardware.ffmpegVersion}${warnings.length ? ' — ' + warnings.join('; ') : ''}`,
          hardware);
      } catch (error) {
        addCheck('hardware', 'warn', `Hardware probe failed: ${error.message}`, null);
      }
    }

    return report;
  }

  /**
   * Per-engine health aggregation for demotion recommendations
   * (backlog 10.6: "Aggregate render time and failure rate per engine").
   */
  async engineHealth() {
    if (!this.db) return { engines: [], generatedAt: new Date().toISOString() };
    const summary = await this.db.getEngineStatsSummary();
    const engines = summary.map(entry => ({
      engine: entry.engine,
      renders: entry.renders,
      failureRate: Number(entry.failureRate.toFixed(3)),
      avgRenderMs: entry.avgRenderMs,
      maxRenderMs: entry.maxRenderMs,
      recommendation: entry.renders >= 3 && entry.failureRate > 0.5
        ? 'demote: failure rate above 50% across ≥3 renders'
        : (entry.avgRenderMs && entry.avgRenderMs > 60000 ? 'slow: average render above 60s — consider reserving longer render windows' : 'healthy')
    }));
    return { engines, generatedAt: new Date().toISOString() };
  }

  /**
   * Per-production tracking summary: cost journal totals + engine stats for
   * that production's scenes.
   */
  async productionTelemetry(productionId) {
    if (!this.db) return null;
    const costEntries = await this.db.listCostEntries({ productionId, limit: 500 });
    const sceneRevisions = await this.db.listSceneCodeRevisions({ productionId, limit: 200 });
    const totalCost = costEntries.filter(e => !e.blocked).reduce((sum, e) => sum + (e.cost || 0), 0);
    return {
      productionId,
      totalCost: Number(totalCost.toFixed(4)),
      costCalls: costEntries.length,
      blockedCalls: costEntries.filter(e => e.blocked).length,
      sceneCodeRevisions: sceneRevisions.length,
      renderTimesMs: sceneRevisions.filter(r => r.renderTimeMs).map(r => r.renderTimeMs),
      generatedAt: new Date().toISOString()
    };
  }

  static hardwareSummary() {
    const cpus = os.cpus();
    return {
      cpuModel: cpus.length ? cpus[0].model.trim() : 'unknown',
      cpuCores: cpus.length,
      totalMemoryGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
      freeMemoryGB: Number((os.freemem() / 1024 ** 3).toFixed(1)),
      platform: `${os.platform()}-${os.arch()}`
    };
  }
}

module.exports = { ObservabilityService };
