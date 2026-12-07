import { many, one, query } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';

// Analytics (plan §10): normalized platform metrics with a CanonicalMetrics
// normalizer; global rollups across channels and platforms. Unknown fields
// land in `raw` so nothing is lost.

const VIEWS = {
  youtube: r => ({ views: r.views, impressions: r.impressions, likes: r.likes, comments: r.comments }),
  tiktok: r => ({ views: r.view_count, likes: r.like_count, comments: r.comment_count, shares: r.share_count }),
  x: r => ({ impressions: r.impression_count, likes: r.like_count, comments: r.reply_count, shares: r.retweet_count }),
  instagram: r => ({ views: r.play_count || r.plays, likes: r.like_count, comments: r.comments_count })
};

export function normalizeMetrics(platform, raw) {
  const map = VIEWS[platform] || (r => ({}));
  const core = map(raw || {});
  return {
    views: core.views || 0,
    impressions: core.impressions || 0,
    likes: core.likes || 0,
    comments: core.comments || 0,
    shares: core.shares || 0,
    watch_time_seconds: raw?.watch_time_seconds || raw?.total_watch_time || 0,
    avg_view_duration_seconds: raw?.average_view_duration || null,
    followers_delta: raw?.followers_delta || 0,
    revenue: raw?.revenue || 0,
    raw: raw || {}
  };
}

export async function recordDailyMetrics({ channelId, platform, externalVideoId, date, metrics }) {
  const n = normalizeMetrics(platform, metrics);
  await query({
    text: `INSERT INTO platform_metrics_daily (id, channel_id, platform, external_video_id, date,
            views, impressions, ctr, watch_time_seconds, avg_view_duration_seconds, likes, comments, shares, followers_delta, revenue, raw)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (channel_id, platform, external_video_id, date) DO UPDATE SET
             views=$6, impressions=$7, ctr=$8, watch_time_seconds=$9, avg_view_duration_seconds=$10,
             likes=$11, comments=$12, shares=$13, followers_delta=$14, revenue=$15, raw=$16`,
    values: [genId('m'), channelId, platform, externalVideoId || null, date,
      n.views, n.impressions, n.impressions ? Number((n.views / n.impressions).toFixed(4)) : null,
      n.watch_time_seconds, n.avg_view_duration_seconds, n.likes, n.comments, n.shares, n.followers_delta, n.revenue,
      JSON.stringify(n.raw)]
  });
}

export async function globalAnalytics({ from = null, to = null, platform = null } = {}) {
  const filters = ['TRUE'];
  const values = [];
  if (from) { values.push(from); filters.push(`date >= $${values.length}`); }
  if (to) { values.push(to); filters.push(`date <= $${values.length}`); }
  if (platform) { values.push(platform); filters.push(`platform = $${values.length}`); }
  const where = filters.join(' AND ');

  const totals = await one({
    text: `SELECT COALESCE(SUM(views),0)::int AS views,
                   COALESCE(SUM(impressions),0)::int AS impressions,
                   COALESCE(SUM(watch_time_seconds),0)::int AS watch_time,
                   COALESCE(SUM(likes),0)::int AS likes,
                   COALESCE(SUM(comments),0)::int AS comments,
                   COALESCE(SUM(shares),0)::int AS shares,
                   COALESCE(SUM(revenue),0) AS revenue,
                   COUNT(DISTINCT channel_id)::int AS channels
            FROM platform_metrics_daily WHERE ${where}`,
    values
  });

  const byPlatform = await many({
    text: `SELECT platform,
                  COALESCE(SUM(views),0)::int AS views,
                  COALESCE(SUM(watch_time_seconds),0)::int AS watch_time,
                  COALESCE(SUM(revenue),0) AS revenue
           FROM platform_metrics_daily WHERE ${where} GROUP BY platform`,
    values
  });

  const byChannel = await many({
    text: `SELECT m.channel_id, c.name AS channel_name, c.mode_id,
                  COALESCE(SUM(m.views),0)::int AS views,
                  COALESCE(SUM(m.watch_time_seconds),0)::int AS watch_time,
                  COALESCE(SUM(m.revenue),0) AS revenue
           FROM platform_metrics_daily m
           JOIN channels c ON c.id = m.channel_id
           WHERE ${where.replace(/TRUE/, 'TRUE')} ${platform ? `AND m.platform = $${values.length}` : ''}
           GROUP BY m.channel_id, c.name, c.mode_id ORDER BY views DESC`,
    values
  });

  const daily = await many({
    text: `SELECT date,
                  COALESCE(SUM(views),0)::int AS views,
                  COALESCE(SUM(watch_time_seconds),0)::int AS watch_time,
                  COALESCE(SUM(revenue),0) AS revenue
           FROM platform_metrics_daily WHERE ${where} GROUP BY date ORDER BY date ASC`,
    values
  });

  const ctr = totals?.impressions ? Number((totals.views / totals.impressions).toFixed(4)) : null;
  return { totals: { ...totals, ctr }, byPlatform, byChannel, daily };
}

export async function channelAnalytics(channelId, { from = null, to = null } = {}) {
  const filters = ['channel_id = $1'];
  const values = [channelId];
  if (from) { values.push(from); filters.push(`date >= $${values.length}`); }
  if (to) { values.push(to); filters.push(`date <= $${values.length}`); }
  const where = filters.join(' AND ');

  const totals = await one({
    text: `SELECT COALESCE(SUM(views),0)::int AS views,
                   COALESCE(SUM(impressions),0)::int AS impressions,
                   COALESCE(SUM(watch_time_seconds),0)::int AS watch_time,
                   COALESCE(SUM(likes),0)::int AS likes,
                   COALESCE(SUM(comments),0)::int AS comments,
                   COALESCE(SUM(revenue),0) AS revenue
           FROM platform_metrics_daily WHERE ${where}`,
    values
  });

  const byPlatform = await many({
    text: `SELECT platform, COALESCE(SUM(views),0)::int AS views,
                  COALESCE(SUM(watch_time_seconds),0)::int AS watch_time,
                  COALESCE(SUM(revenue),0) AS revenue
           FROM platform_metrics_daily WHERE ${where} GROUP BY platform`,
    values
  });

  const byVideo = await many({
    text: `SELECT m.external_video_id, p.title,
                  COALESCE(SUM(m.views),0)::int AS views,
                  COALESCE(SUM(m.likes),0)::int AS likes,
                  COALESCE(SUM(m.comments),0)::int AS comments
           FROM platform_metrics_daily m
           LEFT JOIN productions p ON p.id IN (SELECT production_id FROM publish_targets pt WHERE pt.external_video_id = m.external_video_id)
           WHERE ${where} AND m.external_video_id IS NOT NULL
           GROUP BY m.external_video_id, p.title ORDER BY views DESC LIMIT 20`,
    values
  });

  const daily = await many({
    text: `SELECT date, COALESCE(SUM(views),0)::int AS views,
                  COALESCE(SUM(watch_time_seconds),0)::int AS watch_time
           FROM platform_metrics_daily WHERE ${where} GROUP BY date ORDER BY date ASC`,
    values
  });

  const topProduction = await many({
    text: `SELECT p.id, p.title, p.status, p.format, p.duration_seconds, p.created_at
           FROM productions p WHERE p.channel_id=$1 ORDER BY p.created_at DESC LIMIT 5`,
    values: [channelId]
  });

  return { totals, byPlatform, byVideo, daily, topProduction };
}
