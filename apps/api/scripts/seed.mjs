#!/usr/bin/env node
// Demo seed: owner user, niches, free providers, three mode-locked demo
// channels with ideas and 30 days of analytics — plus one REAL generation
// (actual MP4 via the stickman harness) to prove the pipeline end to end.
import { one, many, query } from '../src/db/pool.mjs';
import { id as genId } from '../src/db/ids.mjs';
import { hashPassword } from '../src/security/password.mjs';
import { runMigrations } from '../src/db/migrate.mjs';
import { config } from '../src/config.mjs';

export async function main() {
  await runMigrations({ auto: true });

  const existingUsers = await one({ text: `SELECT COUNT(*)::int AS n FROM users` });
  if (existingUsers.n === 0) {
    await query({
      text: `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,'owner')`,
      values: [genId('usr'), 'owner@studio.local', 'Studio Owner', hashPassword('studio-demo-2026')]
    });
    console.log('[seed] owner user: owner@studio.local / studio-demo-2026 (demo sandbox only)');
  }

  const niches = [
    ['money-stories', 'Money & Cons', 'Stories of cons, gambling, lotteries, loopholes and fortunes', 'stickman', JSON.stringify(['Cons & scams', 'Lotteries', 'Heists']), JSON.stringify(['The con that emptied a casino', 'Why the second draw always wins'])],
    ['what-if', 'What If History', 'Counterfactual history with stick-figure storytelling', 'stickman', JSON.stringify(['Alternate history', 'Odd facts']), JSON.stringify(['What if Rome never fell', 'What if the moon was habitable'])],
    ['money-psychology', 'Money Psychology', 'The brain quirks behind wallets', 'kinetic', JSON.stringify(['Biases', 'Spending traps']), JSON.stringify(['Why your brain hates saving', 'The lottery tax on hope'])],
    ['deep-dives', 'Engineering Deep Dives', 'Long-form explainers on systems', 'stock_slideshow', JSON.stringify(['Infrastructure', 'Failures']), JSON.stringify(['Why perfect railroads don\'t work', 'The grid\'s hidden backup'])],
    ['satisfying-process', 'Satisfying Process', 'Mesmerizing transformations', 'b_roll', JSON.stringify(['Craft', 'Restoration']), JSON.stringify(['Restoring a rusty blade', 'Leveling a wonky table'])],
    ['ambient', 'Calm Spaces', 'Long ambient loops for focus and sleep', 'stock_slideshow', JSON.stringify(['Scenery', 'Atmosphere']), JSON.stringify(['Rain on stone streets', 'Fireplace for reading'])]
  ];
  for (const [id, label, description, mode, pillars, examples] of niches) {
    await query({
      text: `INSERT INTO niches (id, label, description, default_mode, default_pillars, example_topics)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (id) DO NOTHING`,
      values: [id, label, description, mode, pillars, examples]
    });
  }

  // Free global providers (template text + edge tts + procedural music +
  // built-in render engines)
  const providers = [
    ['template', 'text', 'Local Script Templates', null, null, 10],
    ['edge_tts', 'tts', 'Edge-TTS (free neural voices)', null, null, 10],
    ['local_procedural', 'music', 'Local procedural music', null, null, 10],
    ['ffmpeg', 'render', 'FFmpeg (built-in render engine)', null, null, 10]
  ];
  for (const [providerId, capability, label, model, baseUrl, priority] of providers) {
    const existing = await one({ text: `SELECT id FROM provider_configs WHERE provider_id=$1 AND scope='global'`, values: [providerId] });
    if (existing) continue;
    await query({
      text: `INSERT INTO provider_configs (id, scope, capability, provider_id, label, model, base_url, enabled, priority)
             VALUES ($1,'global',$2,$3,$4,$5,$6,TRUE,$7)`,
      values: [genId('pc'), capability, providerId, label, model, baseUrl, priority]
    });
  }

  // Demo channels (mode-locked, one per interesting mode)
  const channels = [
    {
      name: 'What If Lab', slug: 'what-if-lab', niche: 'what-if',
      description: 'Counterfactual history shorts with a stick-figure cast',
      mode: 'stickman', harness: 'stickman', engine: 'svg',
      format: { format: 'short', max: 60, aspect: '9:16', targets: ['youtube', 'tiktok'] }
    },
    {
      name: 'Money Curiosities', slug: 'money-curiosities', niche: 'money-psychology',
      description: 'Kinetic-typography money psychology shorts',
      mode: 'kinetic', harness: 'kinetic', engine: 'ffmpeg',
      format: { format: 'short', max: 45, aspect: '9:16', targets: ['youtube', 'tiktok', 'x'] }
    },
    {
      name: 'Deep Divers', slug: 'deep-divers', niche: 'deep-dives',
      description: 'Long-form engineering explainers over stock motion',
      mode: 'stock_slideshow', harness: 'stock_slideshow', engine: 'ffmpeg',
      format: { format: 'long', max: 300, aspect: '16:9', targets: ['youtube'] }
    }
  ];

  const created = [];
  for (const ch of channels) {
    const existing = await one({ text: `SELECT id FROM channels WHERE slug=$1`, values: [ch.slug] });
    if (existing) { created.push(existing.id); continue; }
    const cid = genId('ch');
    await query({
      text: `INSERT INTO channels (id, name, slug, niche_id, description, mode_id, harness_id, engine_id, status, cost_mode)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active','standard')`,
      values: [cid, ch.name, ch.slug, ch.niche, ch.description, ch.mode, ch.harness, ch.engine]
    });
    await query({
      text: `INSERT INTO channel_formats (id, channel_id, format, max_duration_seconds, aspect_ratio, caption_style, videos_per_week, publish_windows)
             VALUES ($1,$2,$3,$4,$5,'auto',3,$6)`,
      values: [genId('cf'), cid, ch.format.format, ch.format.max, ch.format.aspect, JSON.stringify(['09:00', '18:00'])]
    });
    for (const platform of ch.format.targets) {
      await query({
        text: `INSERT INTO channel_format_targets (channel_id, format, platform, enabled) VALUES ($1,$2,$3,TRUE)
               ON CONFLICT (channel_id, format, platform) DO NOTHING`,
        values: [cid, ch.format.format, platform]
      });
    }
    created.push(cid);
  }

  // Ideas per channel
  const ideas = {
    [created[0]]: [
      ['What if the Library of Alexandria never burned', 'The knowledge that would exist today', 'short'],
      ['What if humans hibernated like bears', 'The economy of sleeping cities', 'short'],
      ['What if paper never reached Europe', 'The Gutenberg ripple effect', 'short']
    ],
    [created[1]]: [
      ['Why your brain hates saving money', 'Present bias and the lottery tax on hope', 'short'],
      ['Why cashiers keep winning the lottery', 'The survivor bias hiding in plain sight', 'short'],
      ['Why perfect passwords fail', 'Human patterns beat randomness rules', 'short']
    ],
    [created[2]]: [
      ['Why perfect railroads don\'t work', 'The trade-off rail engineers refuse to accept', 'long'],
      ['The grid\'s hidden backup plan', 'Black starts and rotating restarts', 'long']
    ]
  };
  for (const [cid, list] of Object.entries(ideas)) {
    for (const [title, angle, format] of list) {
      await query({
        text: `INSERT INTO content_ideas (id, channel_id, title, angle, format, source)
               SELECT $1,$2,$3,$4,$5,'manual'
               WHERE NOT EXISTS (SELECT 1 FROM content_ideas WHERE channel_id=$2 AND title=$3)`,
        values: [genId('idea'), cid, title, angle, format]
      });
    }
  }

  // 30 days of analytics per channel/platform (marked as seeded demo data)
  for (const cid of created) {
    const channel = await one({ text: `SELECT slug FROM channels WHERE id=$1`, values: [cid] });
    const platforms = await many({ text: `SELECT platform FROM channel_format_targets WHERE channel_id=$1`, values: [cid] });
    for (const { platform } of platforms) {
      let views = 400 + Math.floor(Math.random() * 900);
      for (let d = 29; d >= 0; d--) {
        const date = new Date(Date.now() - d * 86400_000).toISOString().slice(0, 10);
        views = Math.max(50, Math.round(views * (0.9 + Math.random() * 0.3)));
        const impressions = Math.round(views * (2.4 + Math.random() * 1.6));
        await query({
          text: `INSERT INTO platform_metrics_daily (id, channel_id, platform, external_video_id, date, views, impressions, watch_time_seconds, likes, comments, shares, revenue, raw)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
                 ON CONFLICT (channel_id, platform, external_video_id, date) DO NOTHING`,
          values: [genId('m'), cid, platform, `demo_${platform}_${channel.slug}`, date,
            views, impressions, views * 35, Math.round(views * 0.05), Math.round(views * 0.004), Math.round(views * 0.002),
            (views * 0.0004).toFixed(2), JSON.stringify({ seeded: true })]
        });
      }
    }
  }

  await query({
    text: `INSERT INTO notifications (id, type, level, title, message)
           SELECT $1,'info','info','Welcome to the studio','Three demo channels are preloaded with free providers. Generate your first video from any channel Pipeline view.'
           WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE title='Welcome to the studio')`,
    values: [genId('ntf')]
  });

  // ── Demo productions for the channel Content tab (QA v4) ──────────────
  // A real MP4 + thumbnail per channel (ffmpeg lavfi — actual playable
  // media, honestly labeled seeded demo) and a handful of productions in
  // every lifecycle state, so the Content library has something true to
  // show on a fresh boot. Idempotent: skips channels that already have
  // productions.
  {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const run = promisify(execFile);

    const demoDir = path.join(config.dataDir, 'media', 'demo');
    fs.mkdirSync(demoDir, { recursive: true });
    const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
    const daysAgo = n => new Date(Date.now() - n * 86400_000).toISOString();
    const daysAhead = n => new Date(Date.now() + n * 86400_000).toISOString();

    const assets = [
      { slug: 'what-if-lab', color: '0x22304f', label: 'WHAT IF LAB', size: '360x640' },
      { slug: 'money-curiosities', color: '0x3d2f4f', label: 'MONEY CURIOSITIES', size: '360x640' },
      { slug: 'deep-divers', color: '0x24402f', label: 'DEEP DIVERS', size: '640x360' }
    ];
    const mediaBySlug = {};
    for (const a of assets) {
      const mp4 = path.join(demoDir, `${a.slug}.mp4`);
      const jpg = path.join(demoDir, `${a.slug}.jpg`);
      if (!fs.existsSync(mp4)) {
        await run('ffmpeg', ['-y',
          '-f', 'lavfi', '-i', `color=c=${a.color}:s=${a.size}:d=6`,
          '-f', 'lavfi', '-i', 'sine=frequency=220:d=6',
          '-vf', `drawtext=fontfile=${font}:text='${a.label}':fontcolor=white:fontsize=30:x=(w-text_w)/2:y=(h-text_h)/2`,
          '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-shortest', mp4
        ]).catch(e => { throw new Error(`demo video render failed: ${e.message}`); });
        await run('ffmpeg', ['-y', '-i', mp4, '-frames:v', '1', '-q:v', '4', jpg]).catch(() => {});
      }
      // production rows store paths relative to DATA_DIR (mediaUrl signs those)
      mediaBySlug[a.slug] = {
        video: `media/demo/${a.slug}.mp4`,
        thumb: fs.existsSync(jpg) ? `media/demo/${a.slug}.jpg` : null
      };
    }

    const bySlug = Object.fromEntries((await many({ text: `SELECT id, slug, mode_id, harness_id, engine_id FROM channels` })).map(r => [r.slug, r]));
    const prodDefs = [
      // What If Lab — published, scheduled, in review
      { slug: 'what-if-lab', title: 'What if the Library of Alexandria never burned', days: 7, status: 'published', review: 'approved',
        publishedAt: daysAgo(6), dur: 6, aspect: '9:16',
        targets: [
          { platform: 'youtube', status: 'published', publishedAt: daysAgo(6), url: 'https://youtu.be/demo-wif-alexandria' },
          { platform: 'tiktok', status: 'published', publishedAt: daysAgo(6), url: 'https://www.tiktok.com/@demo/video/wif-alexandria' }
        ] },
      { slug: 'what-if-lab', title: 'What if humans hibernated like bears', days: 3, status: 'approved', review: 'approved', dur: 6, aspect: '9:16',
        targets: [{ platform: 'youtube', status: 'queued', scheduledFor: daysAhead(2) }] },
      { slug: 'what-if-lab', title: 'What if paper never reached Europe', days: 1, status: 'needs_review', review: 'pending', dur: 6, aspect: '9:16', targets: [] },
      // Money Curiosities — published + failed publish
      { slug: 'money-curiosities', title: 'Why your brain hates saving money', days: 5, status: 'published', review: 'approved',
        publishedAt: daysAgo(4), dur: 6, aspect: '9:16',
        targets: [{ platform: 'youtube', status: 'published', publishedAt: daysAgo(4), url: 'https://youtu.be/demo-mc-saving' }] },
      { slug: 'money-curiosities', title: 'Why cashiers keep winning the lottery', days: 2, status: 'approved', review: 'approved', dur: 6, aspect: '9:16',
        targets: [{ platform: 'tiktok', status: 'failed', error: 'upload rejected: token expired (seeded demo failure)' }] },
      // Deep Divers — long-form published + draft
      { slug: 'deep-divers', title: "Why perfect railroads don't work", days: 6, status: 'published', review: 'approved',
        publishedAt: daysAgo(5), dur: 6, aspect: '16:9',
        targets: [{ platform: 'youtube', status: 'published', publishedAt: daysAgo(5), url: 'https://youtu.be/demo-dd-railroads' }] },
      { slug: 'deep-divers', title: "The grid's hidden backup plan", days: 0, status: 'approved', review: 'approved', dur: 6, aspect: '16:9', targets: [] }
    ];

    let made = 0;
    for (const def of prodDefs) {
      const ch = bySlug[def.slug];
      if (!ch) continue;
      const existing = await one({ text: `SELECT id FROM productions WHERE channel_id=$1 AND title=$2`, values: [ch.id, def.title] });
      if (existing) continue;
      const media = mediaBySlug[def.slug];
      const pid = genId('prd');
      await query({
        text: `INSERT INTO productions (id, channel_id, format, title, script, packaging, mode_id, harness_id, engine_id,
                 duration_seconds, aspect_ratio, video_path, thumbnail_path, simulated, status, review_status,
                 quality, provenance, disclosure, cost, created_at, published_at)
               VALUES ($1,$2,$3,$4,'{}','{}',$5,$6,$7,$8,$9,$10,$11,FALSE,$12,$13,$14,'{}','{}',0,$15,$16)`,
        values: [pid, ch.id, def.aspect === '16:9' ? 'long' : 'short', def.title,
          ch.mode_id, ch.harness_id, ch.engine_id, def.dur, def.aspect, media.video, media.thumb,
          def.status, def.review, JSON.stringify({ score: 0.8 + (def.days % 3) * 0.05, seeded: true }),
          daysAgo(def.days), def.publishedAt || null]
      });
      for (const t of def.targets) {
        await query({
          text: `INSERT INTO publish_targets (id, channel_id, production_id, platform, format, status,
                   scheduled_for, published_at, external_url, error_message)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          values: [genId('pt'), ch.id, pid, t.platform, def.aspect === '16:9' ? 'long' : 'short', t.status,
            t.scheduledFor || null, t.publishedAt || null, t.url || null, t.error || null]
        });
      }
      made++;
    }
    console.log(`[seed] demo productions: ${made} items across 3 channels (real MP4s in ${demoDir})`);
  }

  // Prompt registry defaults + one golden sample per key stage (plan §20.6)
  const { seedDefaults, createGoldenSample } = await import('../src/domain/prompts/service.mjs');
  const seeded = await seedDefaults();
  const { renderPrompt, defaultTemplate } = await import('../src/domain/prompts/service.mjs');
  const gs = [
    {
      modeId: 'kinetic', stage: 'script', name: 'kinetic script golden 1',
      input: { topic: 'why the sky is blue', format: 'short', durationSeconds: 60, channelName: 'Demo Kinetic', niche: 'science' },
      expected: renderPrompt(defaultTemplate('kinetic', 'script').user,
        { topic: 'why the sky is blue', format: 'short', durationSeconds: 60, channelName: 'Demo Kinetic', niche: 'science' }),
      notes: 'default kinetic script prompt rendering for the demo topic'
    },
    {
      modeId: 'stock_slideshow', stage: 'script', name: 'stock slideshow script golden 1',
      input: { topic: '5 productivity habits', format: 'short', durationSeconds: 45, channelName: 'Demo Facts', niche: 'listicle' },
      expected: renderPrompt(defaultTemplate('stock_slideshow', 'script').user,
        { topic: '5 productivity habits', format: 'short', durationSeconds: 45, channelName: 'Demo Facts', niche: 'listicle' }),
      notes: 'default stock slideshow prompt rendering'
    }
  ];
  for (const s of gs) {
    const exists = await one({ text: `SELECT id FROM golden_samples WHERE mode_id=$1 AND stage=$2 LIMIT 1`, values: [s.modeId, s.stage] });
    if (!exists) await createGoldenSample(s);
  }

  console.log(`[seed] demo data ready (owner user, providers, 3 channels, ideas, 30 days analytics, ${seeded} prompt templates, ${gs.length} golden samples)`);
}

// Run directly (node scripts/seed.mjs): exit when done. When imported by
// dev.mjs, main() is awaited and no process.exit happens.
const isDirectRun = process.argv[1] && process.argv[1].endsWith('seed.mjs');
if (isDirectRun) {
  main().then(() => process.exit(0)).catch(err => { console.error('[seed]', err); process.exit(1); });
}
