#!/usr/bin/env node
// render-demo.mjs — one REAL render per demo channel, through the channel's
// actual engine and providers (edge-tts voice, the mode's own frame stage,
// gates, word-timed captions, thumbnail from the finished video).
//
// The seed uses this so every channel's demo video matches the channel:
// its mode, its script, its voice — no generic filler.
//
//   node scripts/render-demo.mjs --slug what-if-lab [--force]
//
// Idempotent: skips channels that already have a demo production
// (productions.job_id = 'demo_<slug>') unless --force.

import path from 'node:path';
import fs from 'node:fs';
import { one, query } from '../src/db/pool.mjs';
import { id as genId } from '../src/db/ids.mjs';
import { makeCtx, recordCost } from '../src/pipeline/stages.mjs';
import { resolveProvider } from '../src/domain/providers/registry.mjs';
import { getHarnessClass } from '../src/harness/registry.mjs';
import { runMigrations } from '../src/db/migrate.mjs';

// Channel-appropriate demo scripts — written to the stickman style bible:
// actable, concrete, hook → beat → wait → twist, no CTA.
export const DEMO_SCRIPTS = {
  'what-if-lab': {
    topic: 'What if the Library of Alexandria never burned',
    title: 'What If the Library of Alexandria Never Burned?',
    scenes: [
      { kind: 'hook', narration: 'Imagine every book that ever existed, kept in one building. Now imagine it burning in a single afternoon.', on_screen: 'ONE BUILDING', duration_seconds: 6 },
      { kind: 'scene', narration: 'The library held half a million scrolls — most of them the only copy on Earth. Losing it set knowledge back by centuries.', on_screen: 'HALF A MILLION SCROLLS', duration_seconds: 7 },
      { kind: 'scene', narration: 'But here is what nobody mentions: most scrolls were copies of copies, already half wrong.', on_screen: 'COPIES OF COPIES', duration_seconds: 5 },
      { kind: 'scene', narration: 'Wait — so the fire destroyed knowledge, or just the illusion of it? Hold that thought for the twist.', on_screen: 'WAIT… WHY?', duration_seconds: 6 },
      { kind: 'scene', narration: 'The twist: the library died slowly, from budget cuts, a hundred years before any fire. The fire was just the closing scene.', on_screen: 'THE TWIST', duration_seconds: 7 },
      { kind: 'scene', narration: 'So next time someone blames one flame for the dark ages, remember: knowledge rarely burns. It just stops getting funded.', on_screen: 'THE POINT', duration_seconds: 7 }
    ]
  },
  'money-curiosities': {
    topic: 'Why your brain hates saving money',
    title: 'Why Your Brain Hates Saving Money',
    scenes: [
      { kind: 'hook', narration: 'Your brain treats one hundred dollars today as a prize, and one hundred dollars next month as a rumor.', on_screen: 'NOW VS LATER', duration_seconds: 6 },
      { kind: 'scene', narration: 'Behavioral scientists call it present bias. The further away a reward is, the more abstract your brain renders it.', on_screen: 'PRESENT BIAS', duration_seconds: 7 },
      { kind: 'scene', narration: 'Lottery tickets exploit the same wiring in reverse: a tiny chance now beats a certain payoff later.', on_screen: 'THE LOTTERY TAX', duration_seconds: 6 },
      { kind: 'scene', narration: 'Wait — if the bias is so obvious, why does nobody fix it? Because the fix is boring, and boring never wins attention.', on_screen: 'WAIT… WHY?', duration_seconds: 6 },
      { kind: 'scene', narration: 'The twist: your future self is a stranger to your brain. Saving literally feels like giving money away.', on_screen: 'THE TWIST', duration_seconds: 7 },
      { kind: 'scene', narration: 'So automate it. A transfer you never see is a decision you never have to win.', on_screen: 'THE POINT', duration_seconds: 5 }
    ]
  },
  'deep-divers': {
    topic: "Why perfect railroads don't work",
    title: "Why Perfect Railroads Don't Work",
    scenes: [
      { kind: 'hook', narration: 'The fastest railroad in the world once had a problem: it was too perfect to actually work.', on_screen: 'TOO PERFECT', duration_seconds: 6 },
      { kind: 'scene', narration: 'Perfectly spaced trains need perfectly equal loading times. One slow passenger breaks the entire schedule downstream.', on_screen: 'THE DOMINO', duration_seconds: 7 },
      { kind: 'scene', narration: 'Real networks survive by building slack into the plan — deliberate imperfection as engineering.', on_screen: 'BUILT-IN SLACK', duration_seconds: 6 },
      { kind: 'scene', narration: 'Wait — so the answer to a better system is a worse-looking plan? Exactly.', on_screen: 'WAIT… WHY?', duration_seconds: 5 },
      { kind: 'scene', narration: 'The twist: the same rule runs the internet, hospitals, and your calendar. Zero slack means one shock breaks everything.', on_screen: 'THE TWIST', duration_seconds: 7 },
      { kind: 'scene', narration: 'So the next time a plan looks wastefully loose, check what that slack is actually buying you.', on_screen: 'THE POINT', duration_seconds: 6 }
    ]
  }
};

export async function renderDemo({ slug, force = false }) {
  await runMigrations({ auto: true });
  const channel = await one({ text: `SELECT * FROM channels WHERE slug=$1`, values: [slug] });
  if (!channel) throw new Error(`no channel with slug ${slug}`);
  const formatRow = await one({
    text: `SELECT * FROM channel_formats WHERE channel_id=$1 ORDER BY format`,
    values: [channel.id]
  });
  if (!formatRow) throw new Error(`channel ${slug} has no format row`);
  const spec = DEMO_SCRIPTS[slug];
  if (!spec) throw new Error(`no demo script for ${slug}`);

  const jobId = `demo_${slug}`;
  // a real (minimal) job row — productions.job_id is FK-bound to
  // generation_jobs, and the demo production should be traceable anyway
  await query({
    text: `INSERT INTO generation_jobs (id, channel_id, format, topic, status, stage, idempotency_key, brief)
           VALUES ($1,$2,$3,$4,'processing','voice',$5,$6)
           ON CONFLICT (id) DO UPDATE SET status='processing', stage='voice', progress=5`,
    values: [jobId, channel.id, formatRow.format, spec.topic, `demo|${slug}`, 'Seeded demo render — produced by the channel\'s own engine.']
  }).catch(() => {/* ON CONFLICT covers reruns; ignore races */});

  const existing = !force && await one({
    text: `SELECT id, video_path, thumbnail_path, duration_seconds, quality->>'score' AS score FROM productions WHERE job_id=$1 AND video_path IS NOT NULL LIMIT 1`,
    values: [jobId]
  });
  if (existing) return { reused: true, productionId: existing.id, videoRel: existing.video_path, thumbRel: existing.thumbnail_path, duration: existing.duration_seconds, quality: existing.score };

  // providers: the channel's real resolved stack (text not needed — script
  // is injected; music skipped to keep the demo render fast)
  const providers = {};
  for (const cap of ['tts']) {
    providers[cap] = await resolveProvider({ channelId: channel.id, capability: cap, costMode: channel.cost_mode, modeId: channel.mode_id, requireHealthy: false });
  }
  providers.text = null;
  providers.image = null;
  providers.music = null;
  providers.video = null;
  if (!providers.tts) throw new Error(`no tts provider resolved for ${slug}`);

  const HarnessClass = getHarnessClass(channel.harness_id);
  if (!HarnessClass) throw new Error(`harness ${channel.harness_id} not found`);

  const job = { id: jobId, channel_id: channel.id, format: formatRow.format, topic: spec.topic, harness_snapshot: { id: channel.harness_id }, engine_snapshot: { id: channel.engine_id } };
  const ctx = makeCtx({ job, channel, formatRow, providers, logger: console });
  ctx.durationBounds = { min: 0, max: formatRow.max_duration_seconds };

  // inject the demo script + packaging (plan/script/packaging are skipped)
  ctx.script = {
    title: spec.title,
    scenes: spec.scenes.map((s, i) => ({
      idx: i, kind: s.kind, narration: s.narration, on_screen: s.on_screen,
      duration_seconds: s.duration_seconds
    })),
    claims: [], cta: ''
  };
  ctx.packaging = { title: spec.title, tags: [slug, 'demo'], syntheticVisuals: false };

  const stages = HarnessClass.stagePlan({ channel, format: formatRow.format })
    .filter(s => !['plan', 'script', 'packaging'].includes(s));
  for (const stage of stages) {
    console.log(`[render-demo:${slug}] stage ${stage}`);
    await HarnessClass.execute(stage, ctx);
  }

  // the demo production is PUBLISHED seed data, not a review item
  await query({
    text: `UPDATE productions SET status='published', review_status='approved', published_at=now() - interval '2 days' WHERE id=$1`,
    values: [ctx.productionId]
  });
  await query({
    text: `INSERT INTO publish_targets (id, channel_id, production_id, platform, format, status, published_at, external_url)
           VALUES ($1,$2,$3,$4,$5,'published', now() - interval '2 days', $6)
           ON CONFLICT DO NOTHING`,
    values: [genId('pt'), channel.id, ctx.productionId, formatRow.format === 'long' ? 'youtube' : 'youtube', formatRow.format, 'https://youtu.be/demo-' + slug]
  });
  await query({
    text: `UPDATE generation_jobs SET status='completed', stage='qa', progress=100 WHERE id=$1`,
    values: [jobId]
  });

  return {
    reused: false,
    productionId: ctx.productionId,
    videoRel: ctx.videoPathRel,
    thumbRel: ctx.thumbnailPathRel,
    duration: ctx.totalDuration,
    quality: ctx.quality?.score,
    words: (ctx.narrationEvents || []).length
  };
}

const isDirect = process.argv[1]?.endsWith('render-demo.mjs');
if (isDirect) {
  const args = process.argv.slice(2);
  const slug = args[args.indexOf('--slug') + 1] || 'what-if-lab';
  const force = args.includes('--force');
  renderDemo({ slug, force })
    .then(r => { console.log(JSON.stringify(r, null, 2)); process.exit(0); })
    .catch(e => { console.error('[render-demo]', e); process.exit(1); });
}
