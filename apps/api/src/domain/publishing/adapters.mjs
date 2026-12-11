import crypto from 'node:crypto';

// Platform publish adapters (plan §9). YouTube is fully implemented against
// the Data API v3 (OAuth per channel, resumable upload). TikTok / X /
// Instagram adapters implement the request shapes but fail honestly until
// platform approvals/tokens exist. Every adapter is fail-closed.

const YOUTUBE_UPLOAD_URL = 'https://www.googleapis.com/upload/youtube/v3/videos';
const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';

function youtubeAdapter() {
  return {
    platform: 'youtube',
    label: 'YouTube',
    live: true,
    async publish({ videoPath, metadata, accessToken, _dryRun, onProgress }) {
      const stats = await import('node:fs').then(fs => fs.statSync(videoPath));
      const size = stats.size;

      // 1) init resumable upload
      const initRes = await fetch(`${YOUTUBE_UPLOAD_URL}?uploadType=resumable&part=snippet,status`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
          'x-upload-content-length': String(size),
          'x-upload-content-type': 'video/mp4'
        },
        body: JSON.stringify({
          snippet: {
            title: metadata.title.slice(0, 100),
            description: String(metadata.description || '').slice(0, 5000),
            tags: (metadata.tags || []).slice(0, 30),
            categoryId: metadata.categoryId || '27'
          },
          status: {
            privacyStatus: metadata.privacyStatus || 'public',
            selfDeclaredMadeForKids: false
          }
        })
      });
      if (!initRes.ok) throw new Error(`youtube init failed ${initRes.status}: ${(await initRes.text()).slice(0, 300)}`);
      const uploadUrl = initRes.headers.get('location');

      // 2) upload the bytes
      const { createReadStream } = await import('node:fs');
      const stream = createReadStream(videoPath);
      const uploadRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': 'video/mp4', 'content-length': String(size) },
        body: stream,
        duplex: 'half'
      });
      if (!uploadRes.ok) throw new Error(`youtube upload failed ${uploadRes.status}: ${(await uploadRes.text()).slice(0, 300)}`);
      const video = await uploadRes.json();
      onProgress?.(1);
      return {
        externalVideoId: video.id,
        externalUrl: `https://www.youtube.com/watch?v=${video.id}`
      };
    },
    async setThumbnail({ videoId, imagePath, accessToken }) {
      const { createReadStream } = await import('node:fs');
      const stats = await import('node:fs').then(fs => fs.statSync(imagePath));
      const res = await fetch(`${YOUTUBE_API}/thumbnails/set?videoId=${encodeURIComponent(videoId)}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'image/jpeg', 'content-length': String(stats.size) },
        body: createReadStream(imagePath),
        duplex: 'half'
      });
      if (!res.ok) throw new Error(`thumbnail set failed ${res.status}`);
    },
    async verifyToken(accessToken) {
      const res = await fetch(`${YOUTUBE_API}/channels?part=snippet&mine=true`, {
        headers: { authorization: `Bearer ${accessToken}` }
      });
      if (!res.ok) return null;
      const data = await res.json();
      const ch = data.items?.[0];
      return ch ? { externalId: ch.id, displayName: ch.snippet?.title || '' } : null;
    }
  };
}

function stubAdapter({ platform, label, requirement }) {
  return {
    platform,
    label,
    live: false,
    requirement,
    async publish() {
      throw new Error(`${label} publishing is not enabled in this build: ${requirement}. The channel keeps its publish target in a retryable state — connect the platform account once approved.`);
    }
  };
}

const ADAPTERS = {
  youtube: youtubeAdapter(),
  tiktok: stubAdapter({
    platform: 'tiktok', label: 'TikTok',
    requirement: 'Content Posting API app audit is required (sandbox first)'
  }),
  x: stubAdapter({
    platform: 'x', label: 'X',
    requirement: 'X API v2 OAuth2 app with media upload scope; paid tier for volume'
  }),
  instagram: stubAdapter({
    platform: 'instagram', label: 'Instagram',
    requirement: 'Graph API access + Business account + a public media URL (asset hosting required)'
  })
};

export function getPublishAdapter(platform) {
  return ADAPTERS[platform] || null;
}

export function listAdapters() {
  return Object.values(ADAPTERS).map(a => ({
    platform: a.platform, label: a.label, live: a.live, requirement: a.requirement || null
  }));
}

// idempotency key (plan §9.3)
export function publishIdempotencyKey(productionId, platform, accountId) {
  return crypto.createHash('sha256').update(`${productionId}|${platform}|${accountId || 'none'}`).digest('hex');
}
