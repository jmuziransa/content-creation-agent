'use strict';

/**
 * Quality & Insights Service (feature backlog v2, sections 2.5, 2.8 v2, 3.5, 5.5)
 *
 * - Seamless-loop seam scoring: "identical first and last frame" is not a
 *   reliable loop strategy; the practical path is cross-fade tail-to-head +
 *   algorithmic seam score validation (mean absolute error between the
 *   tail and head frames).
 * - Retention heatmap preview (pre-publish): estimated drop-off points from
 *   hook strength, pacing, and scene types.
 * - Format performance intelligence: which visual modes and scene types
 *   perform best for the channel over time.
 */

const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { getFFmpegPath, getFFprobePath } = require('./ffmpeg');

function promisifyCommand(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 60000 }, (error, stdout) => {
      if (error) reject(new Error(`command failed: ${error.message}`));
      else resolve(stdout);
    });
  });
}

// PSNR prints its summary to stderr; return both streams for callers that need it.
function captureOutput(command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 60000 }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

const LOOP_SEAM_THRESHOLD = 0.06; // mean absolute frame difference (0-1 scale)

class QualityInsightsService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
  }

  // ---- Loop seam quality (backlog 2.8 v2 / 2.1 v2) ----

  /**
   * Algorithmic seam score: compares the first and last frames of a clip.
   * Uses FFmpeg signalstats to compute mean pixel difference between head
   * and tail frames. Lower = better loop quality.
   */
  async evaluateLoopSeam(clipPath) {
    const stats = await fs.stat(clipPath).catch(() => null);
    if (!stats) throw new Error(`Clip not found: ${clipPath}`);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'loop-'));
    try {
      const firstFrame = path.join(tmpDir, 'first.png');
      const lastFrame = path.join(tmpDir, 'last.png');
      const probe = await promisifyCommand(getFFprobePath(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', clipPath]);
      const duration = Number(probe.trim()) || 0;
      if (duration <= 0) throw new Error('Clip duration could not be probed');

      // Frame count for the last-frame index (select by index; -ss with
      // image2 output is unreliable in some FFmpeg builds)
      const countProbe = await promisifyCommand(getFFprobePath(), ['-v', 'error', '-count_packets', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', clipPath]);
      const totalFrames = Number(String(countProbe).trim()) || Math.max(1, Math.round(duration * 24));
      const lastIndex = Math.max(0, totalFrames - 1);

      // Extract first frame and last frame
      await promisifyCommand(getFFmpegPath(), ['-y', '-i', clipPath, '-vf', 'select=eq(n\\,0)', '-frames:v', '1', firstFrame]);
      await promisifyCommand(getFFmpegPath(), ['-y', '-i', clipPath, '-vf', `select=eq(n\\,${lastIndex})`, '-frames:v', '1', lastFrame]);

      // Compare via FFmpeg PSNR (higher = more similar frames); summary is on stderr
      const psnrResult = await captureOutput(getFFmpegPath(), ['-i', firstFrame, '-i', lastFrame, '-lavfi', 'psnr', '-f', 'null', '-']);
      const psnrLine = `${psnrResult.stderr}\n${psnrResult.stdout}`;
      const match = /average:(inf|[\d.]+)/.exec(String(psnrLine));
      const psnr = match ? (match[1] === 'inf' ? Infinity : Number(match[1])) : null;
      if (psnr === null) throw new Error('Loop seam comparison produced no PSNR value');

      // Normalize: PSNR 40+ ≈ near-identical; 20 ≈ very different; inf = identical
      const seamScore = Number.isFinite(psnr) ? Math.max(0, Math.min(1, (45 - psnr) / 40)) : 0;
      const passed = seamScore <= LOOP_SEAM_THRESHOLD;
      const verdict = passed
        ? 'seam is visually continuous'
        : 'seam is visible — apply a tail-to-head cross-fade and re-score';

      return {
        clipPath,
        durationSeconds: Number(duration.toFixed(2)),
        psnr,
        seamScore: Number(seamScore.toFixed(3)),
        passed,
        threshold: LOOP_SEAM_THRESHOLD,
        verdict,
        recommendation: passed ? null : 'Use cross-fade tail-to-head (xfade) and re-evaluate; identical first/last frames are not a reliable loop strategy.',
        evaluatedAt: new Date().toISOString()
      };
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  // ---- Retention heatmap preview (backlog 2.5) ----

  /**
   * Estimate likely drop-off points before human approval, using hook
   * strength, pacing analysis of the script, and per-scene types.
   */
  async buildRetentionHeatmap(productionId) {
    if (!this.db) throw new Error('QualityInsightsService requires a database');
    const bundle = await this.db.getProductionBundle(productionId);
    if (!bundle || !bundle.script) throw new Error(`Production bundle or script missing for ${productionId}`);

    const scenes = await this.db.listProductionScenes(productionId);
    const script = bundle.script;
    const fullScript = String(script.fullScript || script.script || '');
    const hookText = String(script.hook || '');
    const sections = (script.mainContent && script.mainContent.sections) || [];

    // Hook strength: question openers, numbers, superlatives, curiosity gaps
    const hookStrength = this._hookStrength(hookText || fullScript.slice(0, 220));
    // Pacing: words per section vs target ~55 wpm speaking pace
    const pacing = this._pacingAnalysis(sections, scenes);

    const perScene = [];
    let cursor = 0;
    for (const scene of (scenes.length ? scenes : [])) {
      const duration = Number(scene.duration) || 8;
      const startAt = cursor;
      cursor += duration;
      const words = String(scene.scriptText || '').trim().split(/\s+/).filter(Boolean).length;
      const wps = words / Math.max(1, duration);
      const sceneType = this._sceneKind(scene);
      // Retention heuristic by scene kind + pacing
      const base = { hook: 0.82, story_beat: 0.7, evidence: 0.58, cta: 0.4, conclusion: 0.45 }[sceneType] || 0.6;
      const pacingPenalty = wps > 3.2 ? 0.08 : (wps < 1.2 ? 0.04 : 0);
      perScene.push({
        sceneId: scene.id,
        position: scene.position,
        label: scene.label,
        sceneType,
        startAt,
        duration,
        estimatedRetention: Number(Math.max(0.1, base - pacingPenalty).toFixed(2))
      });
    }

    const predictedDropoffs = [];
    for (const scene of perScene) {
      if (scene.estimatedRetention < 0.55) {
        predictedDropoffs.push({
          at: scene.startAt,
          sceneId: scene.sceneId || scene.id,
          reason: `${scene.sceneType} scene with weak expected hold (${scene.label})`,
          severity: scene.estimatedRetention < 0.35 ? 'high' : 'medium'
        });
      }
    }
    if (hookStrength < 0.45) {
      predictedDropoffs.unshift({ at: 0, sceneId: 'hook', reason: 'Weak hook: first 15s do not create a curiosity gap', severity: 'high' });
    }

    const suggestions = [];
    const slowSetup = perScene.filter(s => s.startAt >= 15 && s.startAt <= 40 && s.estimatedRetention < 0.6);
    if (slowSetup.length) suggestions.push('Consider shortening the setup between 0:15–0:40 — these scenes score below the retention bar.');
    const strongScenes = perScene.filter(s => s.estimatedRetention >= 0.7 && s.sceneType === 'story_beat');
    if (strongScenes.length) suggestions.push(`Strong story beats detected (${strongScenes.map(s => s.label).slice(0, 3).join(', ')}) — extend this pattern.`);
    if (pacing.slowSections.length) suggestions.push(`Re-time narration in slow sections (${pacing.slowSections.join(', ')}); consider trimming ${Math.round(pacing.excessSeconds)}s of setup.`);
    if (!suggestions.length) suggestions.push('Pacing and hook strength look healthy; no structural changes suggested.');

    const heatmap = {
      productionId,
      estimated: true,
      hookStrength: Number(hookStrength.toFixed(2)),
      pacingScore: Number(pacing.score.toFixed(2)),
      predictedDropoffs,
      suggestions,
      perScene,
      createdAt: new Date().toISOString()
    };
    await this.db.saveRetentionHeatmap(heatmap);
    return heatmap;
  }

  _hookStrength(hookText) {
    const text = String(hookText || '').toLowerCase();
    if (!text.trim()) return 0.2;
    let score = 0.35;
    if (/\bwhy\b|\bhow\b/.test(text)) score += 0.1;
    if (/\d/.test(text)) score += 0.1;
    if (/\bnever\b|\bnobody\b|\bmost people\b|\bno one\b/.test(text)) score += 0.12;
    if (/\?/.test(text)) score += 0.08;
    if (text.split(/\s+/).length <= 14) score += 0.1;
    if (/tell|story|secret|truth|mistake|wrong/.test(text)) score += 0.08;
    return Math.min(1, score);
  }

  _pacingAnalysis(sections, scenes) {
    const source = scenes.length ? scenes : (sections || []).map((s, i) => ({ label: s.title || `Section ${i + 1}`, scriptText: s.content || '', duration: 20 }));
    let totalWords = 0;
    let totalDuration = 0;
    const slowSections = [];
    let excessSeconds = 0;
    for (const s of source) {
      const words = String(s.scriptText || s.content || '').trim().split(/\s+/).filter(Boolean).length;
      const duration = Number(s.duration) || 20;
      totalWords += words;
      totalDuration += duration;
      const wpm = (words / Math.max(1, duration)) * 60;
      if (wpm > 0 && wpm < 100) {
        slowSections.push(String(s.label || '').slice(0, 30));
        excessSeconds += duration - (words / 2.3); // ~2.3 wps natural pace
      }
    }
    const avgWpm = totalDuration ? (totalWords / totalDuration) * 60 : 0;
    // Ideal speaking pace ~140 wpm; score 1 at 140, falls off either side
    const deviation = Math.abs(avgWpm - 140) / 140;
    return { avgWpm: Math.round(avgWpm), score: Math.max(0, 1 - deviation), slowSections, excessSeconds: Math.max(0, Math.round(excessSeconds)) };
  }

  _sceneKind(scene) {
    const label = String(scene.label || '').toLowerCase();
    if (/hook|cold open/.test(label)) return 'hook';
    if (/intro/.test(label)) return 'story_beat';
    if (/evidence|fact|data|source/.test(label)) return 'evidence';
    if (/cta|call to action|subscribe/.test(label)) return 'cta';
    if (/conclusion|outro/.test(label)) return 'conclusion';
    return 'story_beat';
  }

  // ---- Format performance intelligence (backlog 3.5 / 5.5) ----

  /**
   * Aggregate which visual modes and scene kinds perform best on this
   * channel over time, using performance snapshots joined with the
   * productions' visual modes.
   */
  async formatPerformance() {
    if (!this.db) throw new Error('QualityInsightsService requires a database');
    const rows = await this.db.getAllRows(
      `SELECT p.visual_mode as visualMode, s.scene_metrics as sceneMetrics, s.summary as summary
       FROM retention_snapshots s
       LEFT JOIN productions p ON p.id = s.production_id
       WHERE s.scene_metrics IS NOT NULL`
    );
    const byMode = new Map();
    for (const row of rows) {
      const mode = row.visualMode || 'unrecorded';
      let metrics = {};
      try { metrics = JSON.parse(row.sceneMetrics || '{}'); } catch (error) { /* skip */ }
      const summary = (() => { try { return JSON.parse(row.summary || '{}'); } catch (error) { return {}; } })();
      const avgRetention = metrics.averageSceneRetention ?? summary.averageRetention ?? null;
      if (avgRetention === null || avgRetention === undefined) continue;
      if (!byMode.has(mode)) byMode.set(mode, { mode, samples: 0, totalRetention: 0 });
      const bucket = byMode.get(mode);
      bucket.samples += 1;
      bucket.totalRetention += Number(avgRetention);
    }
    const modes = Array.from(byMode.values()).map(bucket => ({
      mode: bucket.mode,
      samples: bucket.samples,
      averageRetention: Number((bucket.totalRetention / bucket.samples).toFixed(2))
    })).sort((a, b) => b.averageRetention - a.averageRetention);

    const insights = [];
    if (modes.length >= 2) {
      const best = modes[0];
      const worst = modes[modes.length - 1];
      const delta = Number(((best.averageRetention - worst.averageRetention) * 100).toFixed(1));
      insights.push(`${best.mode} explainers retain ${delta}% better than ${worst.mode} on this channel (based on ${best.samples} vs ${worst.samples} samples).`);
    } else if (modes.length === 1) {
      insights.push(`Only one visual mode (${modes[0].mode}) has retention history so far; multi-mode comparison needs at least two modes.`);
    } else {
      insights.push('No scene-aware retention history recorded yet; format intelligence will populate after published videos accumulate retention snapshots.');
    }
    return { modes, insights, generatedAt: new Date().toISOString() };
  }
}

module.exports = { QualityInsightsService, LOOP_SEAM_THRESHOLD };
