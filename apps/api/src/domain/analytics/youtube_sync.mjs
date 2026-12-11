import { many, one, query } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import { recordDailyMetrics } from './service.mjs';
import { notify } from '../notifications/service.mjs';
import { decrypt, encrypt } from '../../security/crypto.mjs';

// YouTube analytics + comment sync (plan §10/§13). Runs from the analytics
// worker tick for every connected YouTube account: refreshes the access
// token when needed, pulls video statistics into
// platform_metrics_daily and comment threads into audience_comments.
// No connected accounts → honest no-op.

const API = 'https://www.googleapis.com/youtube/v3';
const OAUTH = 'https://oauth2.googleapis.com/token';

async function freshAccessToken(account) {
  if (account.token_expires_at && new Date(account.token_expires_at).getTime() > Date.now() + 60_000) {
    return decrypt(account.access_token_encrypted);
  }
  const client = await one({
    text: `SELECT value FROM channel_settings WHERE channel_id=$1 AND key='youtube_oauth_client'`,
    values: [account.channel_id]
  });
  if (!client) throw new Error('OAuth client config missing — reconnect the account');
  const cfg = decrypt(client.value);
  const res = await fetch(OAUTH, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: decrypt(account.refresh_token_encrypted),
      grant_type: 'refresh_token'
    })
  });
  if (!res.ok) throw new Error(`token refresh failed ${res.status}`);
  const tokens = await res.json();
  await query({
    text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ platform_accounts SET access_token_encrypted=$2, token_expires_at=now() + ($3::bigint * interval '1 second'), status='connected' WHERE id=$1`,
    values: [account.id, encrypt(tokens.access_token), tokens.expires_in || 3600]
  });
  return tokens.access_token;
}

async function yt(path, accessToken, params = {}) {
  const url = `${API}/${path}?` + new URLSearchParams(params);
  const res = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`youtube ${path} ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return res.json();
}

export async function syncYouTubeAccount(account) {
  const accessToken = await freshAccessToken(account);
  const synced = { metrics: 0, comments: 0 };

  // 1) the channel's uploads playlist
  const chRes = await yt('channels', accessToken, { part: 'contentDetails,statistics', mine: 'true' });
  const uploadsPlaylist = chRes.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsPlaylist) return synced;

  // 2) recent uploads → statistics (up to 50)
  const vidsRes = await yt('playlistItems', accessToken, { part: 'contentDetails', playlistId: uploadsPlaylist, maxResults: '50' });
  const ids = (vidsRes.items || []).map(i => i.contentDetails?.videoId).filter(Boolean);
  if (!ids.length) return synced;

  const statsRes = await yt('videos', accessToken, { part: 'statistics,contentDetails', id: ids.slice(0, 50).join(',') });
  for (const v of statsRes.items || []) {
    const s = v.statistics || {};
    const cd = v.contentDetails || {};
    await recordDailyMetrics({
      channelId: account.channel_id,
      platform: 'youtube',
      externalVideoId: v.id,
      date: new Date().toISOString().slice(0, 10),
      metrics: {
        views: Number(s.viewCount || 0),
        likes: Number(s.likeCount || 0),
        comments: Number(s.commentCount || 0),
        watch_time_seconds: iso8601ToSeconds(cd.duration) * Number(s.viewCount || 0)
      }
    });
    synced.metrics += 1;
  }

  // 3) latest comment threads on those videos
  for (const videoId of ids.slice(0, 5)) {
    const threads = await yt('commentThreads', accessToken, { part: 'snippet', videoId, maxResults: '20', order: 'time' }).catch(() => null);
    for (const t of threads?.items || []) {
      const c = t.snippet?.topLevelComment?.snippet;
      if (!c) continue;
      const dupe = await one({ text: `SELECT /* unscoped: dedup by unique external_id */ id FROM audience_comments WHERE platform='youtube' AND external_id=$1`, values: [t.id] });
      if (dupe) continue;
      await query({
        text: `INSERT INTO audience_comments (id, channel_id, platform, external_id, author, text, likes, status, created_at)
               VALUES ($1,$2,'youtube',$3,$4,$5,$6,'new',$7)`,
        values: [genId('cm'), account.channel_id, t.id, c.authorDisplayName || 'unknown',
          String(c.textDisplay || '').slice(0, 2000), Number(c.likeCount || 0),
          new Date(c.updatedAt || c.publishedAt || Date.now()).toISOString()]
      }).catch(() => {});
      synced.comments += 1;
    }
  }

  return synced;
}

function iso8601ToSeconds(iso) {
  const m = String(iso || '').match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

export async function syncAllYouTube() {
  const accounts = await many({
    text: `SELECT /* unscoped: sync worker iterates all connected accounts */ * FROM platform_accounts WHERE platform='youtube' AND status='connected'`
  });
  const results = [];
  for (const account of accounts) {
    try {
      results.push({ account: account.display_name || account.external_id, ...(await syncYouTubeAccount(account)) });
    } catch (err) {
      // platform_accounts has no last_error column — the old statement
      // always failed ("column does not exist") and the .catch(() => {})
      // swallowed it, so status never flipped and a broken OAuth account
      // was retried every 15 minutes forever. Keep the error in metadata
      // and log flagging failures instead of hiding them.
      await query({
        text: `UPDATE /* unscoped: id-addressed from a channel-scoped read */ platform_accounts
               SET status='error',
                   metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('last_error', $2::text, 'last_error_at', now())
               WHERE id=$1`,
        values: [account.id, String(err.message).slice(0, 300)]
      }).catch(e => console.error('[youtube_sync] failed to flag account', account.id, e.message));
      await notify({
        channelId: account.channel_id, type: 'provider_failing', level: 'warn',
        title: 'YouTube sync failed', message: String(err.message).slice(0, 200)
      });
    }
  }
  return results;
}
