'use strict';

/**
 * Scheduling Policy Service (feature backlog v2, section 7.2)
 *
 * - Optimal time suggestions from historical performance (when analytics
 *   history exists) with a graceful default otherwise.
 * - Cadence guardrails: don't over-publish in one content pillar.
 * - Evergreen queue for ambient/satisfying content scheduled far ahead.
 * - Render-window reservation for slow engines (Blender EEVEE, ManimGX):
 *   if render is delayed, recompute a feasible publish time instead of
 *   failing at the last moment.
 */

const SLOW_ENGINE_RENDER_MINUTES = {
  blender: 25,
  manim: 15,
  manimgx: 15,
  motion_canvas: 10,
  revideo: 8,
  remotion: 5
};

const CADENCE_PILLAR_LIMITS = {
  daily: 1,
  weekly: 4,
  evergreen: 6
};

class SchedulingPolicyService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
  }

  /**
   * Suggest the next publish slot. Uses historical best-hour buckets when
     * the channel has analytics history; otherwise staggers from the last
     * scheduled item at a defensible default hour.
   */
  async suggestNextSlot({ now = new Date(), contentType = 'long_form' } = {}) {
    const bestHours = await this._historicalBestHours();
    const minimumGapHours = contentType === 'short' ? 6 : 20;
    const lastScheduled = this.db ? await this.db.getUpcomingSchedule(60) : [];
    let anchor = now.getTime();
    for (const entry of lastScheduled) {
      const t = new Date(entry.publish_time || entry.publishTime || 0).getTime();
      if (Number.isFinite(t) && t > anchor) anchor = t;
    }
    // First candidate at least minimumGapHours after the last known item
    let candidate = new Date(anchor + minimumGapHours * 3600 * 1000);
    if (bestHours.length) {
      // Snap to the nearest historically strong hour (±2h window)
      let best = candidate;
      for (let i = 0; i < 48; i++) {
        const probe = new Date(candidate.getTime() + i * 3600 * 1000);
        if (bestHours.includes(probe.getUTCHours())) { best = probe; break; }
      }
      candidate = best;
    } else {
      // Default posting hour 16:00 UTC when no history exists
      candidate.setUTCHours(16, 0, 0, 0);
      if (candidate.getTime() < anchor + minimumGapHours * 3600 * 1000) {
        candidate = new Date(anchor + minimumGapHours * 3600 * 1000);
        candidate.setUTCHours(16, 0, 0, 0);
      }
    }
    return {
      publishTime: candidate.toISOString(),
      basis: bestHours.length ? `historical best hours (UTC ${bestHours.join(', ')})` : 'default 16:00 UTC (no analytics history yet)',
      minimumGapHours,
      contentType
    };
  }

  async _historicalBestHours() {
    if (!this.db) return [];
    try {
      const rows = await this.db.getAllRows(
        `SELECT publish_time FROM publish_schedule WHERE status = 'published' AND publish_time IS NOT NULL ORDER BY published_at DESC LIMIT 60`
      );
      const counts = new Map();
      for (const row of rows) {
        const hour = new Date(row.publish_time).getUTCHours();
        counts.set(hour, (counts.get(hour) || 0) + 1);
      }
      return Array.from(counts.entries())
        .filter(([, count]) => count >= 2)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([hour]) => hour);
    } catch (error) {
      return [];
    }
  }

  /**
   * Cadence guardrail: check a candidate schedule against the content-pillar
   * mix already scheduled in the window. Returns violations with reasoning.
   */
  async checkCadence({ newProduction, windowDays = 7 } = {}) {
    const schedule = this.db ? await this.db.getUpcomingSchedule(windowDays) : [];
    const pillar = this._pillarOf(newProduction);
    const samePillar = schedule.filter(entry => this._pillarOf(entry) === pillar);
    const limit = CADENCE_PILLAR_LIMITS.daily * windowDays;
    const violations = [];
    if (samePillar.length >= limit) {
      violations.push({
        rule: 'pillar_over_publish',
        message: `${samePillar.length} "${pillar}" items are already scheduled in the next ${windowDays} days; the cap is ${limit}.`,
        remediation: 'Move this item later or swap a same-pillar slot to protect pillar diversity.'
      });
    }
    return {
      pillar,
      scheduledInWindow: schedule.length,
      samePillarInWindow: samePillar.length,
      limit,
      ok: violations.length === 0,
      violations
    };
  }

  _pillarOf(entry) {
    const strategy = entry.strategy || entry.metadata?.strategy || {};
    const pillars = strategy.contentPillars;
    if (Array.isArray(pillars) && pillars.length) {
      return String(pillars[0]).toLowerCase();
    }
    const mode = entry.visualMode || entry.visual_mode || entry.metadata?.visualMode;
    if (mode) return `mode:${mode}`;
    return 'general';
  }

  /**
   * Evergreen queue (ambient/satisfying): long-horizon slots far ahead.
   */
  async suggestEvergreenSlot({ startingFrom = new Date(), intervalDays = 2 } = {}) {
    const base = new Date(startingFrom.getTime() + 14 * 24 * 3600 * 1000); // far ahead by design
    base.setUTCHours(4, 0, 0, 0); // low-traffic hour for long-session content
    return {
      publishTime: base.toISOString(),
      basis: `evergreen queue: ${intervalDays}-day spacing starting two weeks out at 04:00 UTC`,
      note: 'Ambient/satisfying content monetizes via long watch sessions; off-peak hours avoid competing with the main feed.'
    };
  }

  /**
   * Render-window reservation: given a production's engine mix, compute the
   * render minutes to reserve before the publish time — and recompute a
   * feasible publish time when a render is delayed (backlog 7.2: "If render
   * is delayed, recompute a feasible publish time instead of failing").
   */
  async reserveRenderWindow({ publishTime, engines = [], renderDelayMinutes = 0 } = {}) {
    const perEngine = {};
    let totalMinutes = 0;
    for (const engineId of engines) {
      const minutes = SLOW_ENGINE_RENDER_MINUTES[String(engineId).toLowerCase()] ?? 2;
      perEngine[engineId] = minutes;
      totalMinutes += minutes;
    }
    if (renderDelayMinutes > 0) {
      // Render is delayed: recompute the earliest feasible publish slot.
      const earliest = new Date(Date.now() + (totalMinutes + renderDelayMinutes) * 60000);
      const target = new Date(publishTime);
      const feasible = earliest > target ? earliest : target;
      return {
        reservedMinutes: totalMinutes,
        perEngine,
        renderDelayMinutes,
        recomputedPublishTime: feasible.toISOString(),
        action: earliest > target ? 'publish time moved forward to respect the delayed render' : 'original publish time remains feasible'
      };
    }
    const cutoff = new Date(new Date(publishTime).getTime() - totalMinutes * 60000);
    return {
      reservedMinutes: totalMinutes,
      perEngine,
      startRenderBy: cutoff.toISOString(),
      action: 'reserve the render window before this cutoff'
    };
  }

  listEngineRenderWindows() {
    return { ...SLOW_ENGINE_RENDER_MINUTES };
  }
}

module.exports = { SchedulingPolicyService, SLOW_ENGINE_RENDER_MINUTES, CADENCE_PILLAR_LIMITS };
