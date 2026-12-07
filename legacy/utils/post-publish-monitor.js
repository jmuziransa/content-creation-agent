'use strict';

/**
 * First-24h Post-Publish Monitor (feature backlog v2, section 7.4)
 *
 * "First 24 h" monitoring alerts (unusual drop-off, comment spikes) that pull
 * relative retention performance and thumbnail CTR where available, and
 * gracefully handle empty results from certain Analytics query scopes —
 * a hard requirement from the backlog's own v2 notes.
 *
 * Runs entirely off data the channel already collected (performance
 * snapshots, engagement store). Where no data exists yet (young videos,
 * restricted Analytics scopes), the monitor reports `insufficient_data`
 * honestly instead of inventing metrics.
 */

class PostPublishMonitor {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
  }

  /**
   * Build the 24h report for a published production.
   */
  async report(productionId) {
    if (!this.db) throw new Error('PostPublishMonitor requires a database');
    const schedule = (await this.db.getUpcomingSchedule(2000)).find(entry => entry.production_id === productionId);
    if (!schedule || !['published'].includes(schedule.status)) {
      throw new Error(`Production ${productionId} is not published yet; the 24h monitor runs after publish.`);
    }
    const publishedAt = schedule.published_at ? new Date(schedule.published_at) : null;
    const hoursSince = publishedAt ? (Date.now() - publishedAt.getTime()) / 3600000 : null;

    const snapshots = await this.db.listPerformanceSnapshots({ videoId: schedule.youtube_id || productionId, limit: 1 }).catch(() => []);
    const snapshot = Array.isArray(snapshots) && snapshots.length ? snapshots[0] : null;
    const comments = await this.db.listAudienceComments({ videoId: schedule.youtube_id || productionId, limit: 20 }).catch(() => null);

    const alerts = [];
    let retention = null;
    let ctr = null;
    let commentCount = 0;

    if (snapshot) {
      retention = snapshot.relativeRetentionPerformance ?? snapshot.summary?.averageRetention ?? null;
      if (retention !== null && Number(retention) < 0.25) {
        alerts.push({ type: 'unusual_dropoff', severity: 'high', message: `Relative retention is ${(Number(retention) * 100).toFixed(0)}% — unusually low for the first day; check the hook and first scene.` });
      }
      ctr = snapshot.thumbnailCtr ?? snapshot.summary?.thumbnailCtr ?? null;
      if (ctr !== null && Number(ctr) < 0.02) {
        alerts.push({ type: 'weak_thumbnail_ctr', severity: 'medium', message: `Thumbnail CTR is ${(Number(ctr) * 100).toFixed(1)}% — below the 2% early bar; consider the thumbnail experiment runner.` });
      }
    }

    if (Array.isArray(comments)) {
      commentCount = comments.length;
      // Comment spike heuristic: more than 1.5 comments/hour in the first day
      if (hoursSince && hoursSince > 1 && commentCount / hoursSince > 1.5) {
        alerts.push({ type: 'comment_spike', severity: 'info', message: `${commentCount} comments in ${hoursSince.toFixed(1)}h — audience is engaging; mine ideas while it is hot.` });
      }
    }

    const hasData = retention !== null || ctr !== null || commentCount > 0;
    return {
      productionId,
      youtubeId: schedule.youtube_id,
      publishedAt: publishedAt ? publishedAt.toISOString() : null,
      hoursSince: hoursSince !== null ? Number(hoursSince.toFixed(1)) : null,
      status: hasData ? 'ok' : 'insufficient_data',
      metrics: { retention, thumbnailCtr: ctr, commentCount },
      alerts,
      note: hasData
        ? null
        : 'No analytics or engagement data is available yet for this video (young video or restricted Analytics scopes). This is reported, not treated as zero performance.',
      checkedAt: new Date().toISOString()
    };
  }

  /**
   * Scan every recently published video (autonomous-friendly).
   */
  async scanRecent({ maxAgeHours = 24, limit = 10 } = {}) {
    if (!this.db) throw new Error('PostPublishMonitor requires a database');
    const entries = (await this.db.getUpcomingSchedule(200)).filter(entry => entry.status === 'published');
    const recent = entries.filter(entry => {
      const t = new Date(entry.published_at || 0).getTime();
      return Number.isFinite(t) && (Date.now() - t) / 3600000 <= maxAgeHours;
    }).slice(0, limit);

    const reports = [];
    for (const entry of recent) {
      const report = await this.report(entry.production_id).catch(error => ({ productionId: entry.production_id, status: 'error', note: error.message }));
      reports.push(report);
    }
    return {
      scannedAt: new Date().toISOString(),
      windowHours: maxAgeHours,
      checked: recent.length,
      alertsTotal: reports.reduce((sum, r) => sum + (r.alerts?.length || 0), 0),
      reports
    };
  }
}

module.exports = { PostPublishMonitor };
