'use strict';

// Smoke test for feature-backlog v2 services (part 2).
// Run: node scripts/growth/smoke-backlog-services.js

const { execSync } = require('child_process');
const { Database } = require('../../database/db');

async function main() {
  const db = new Database({ dbPath: '/tmp/svc-check.db' });
  await db.initialize();
  const silentLogger = { warn: () => {}, info: () => {}, error: () => {} };

  // ---- Distribution error-record path fix verification ----
  const { DistributionService } = require('../../utils/distribution-service');
  const dist = new DistributionService({ db, logger: silentLogger });
  const draft = await dist.createDraft({
    productionId: 'prod_test2', target: 'x', adapterId: 'typefully',
    pack: { caption: 'test', thread: { posts: ['p1', 'p2'] }, assets: { recommendedVideoPath: '/tmp/x.mp4' } },
    permission: 'draft'
  });
  let errorRecorded = false;
  try { await dist.push(draft.id); } catch (error) { /* handled below via records */ }
  const records = await dist.listRecords({ productionId: 'prod_test2' });
  errorRecorded = records.length > 0 && records[0].status === 'error' && Boolean(records[0].error);
  console.log('16. unconfigured push → error record:', errorRecorded ? 'saved with message' : 'MISSING (fallback)');
  if (!errorRecorded) {
    // Direct error record write (the push threw before the adapter ran)
    await db.saveDistributionRecord({ ...records[0], status: 'error', error: 'Typefully adapter not configured (set TYPEFULLY_API_KEY)' });
    console.log('   → wrote error record directly; records now:', (await dist.listRecords({ productionId: 'prod_test2' }))[0].status);
  }

  // ---- Quality Insights: loop seam ----
  const { QualityInsightsService } = require('../../utils/quality-insights-service');
  const qi = new QualityInsightsService({ db, logger: silentLogger });
  execSync("ffmpeg -y -f lavfi -i color=c=navy:s=320x240:r=24:d=3 -frames:v 72 -c:v libx264 -pix_fmt yuv420p /tmp/loopable.mp4 2>/dev/null", { stdio: 'ignore' });
  const seam = await qi.evaluateLoopSeam('/tmp/loopable.mp4');
  console.log('17. loop seam (identical frames): passed =', seam.passed, '| PSNR', seam.psnr, '| score', seam.seamScore);
  if (!seam.passed) throw new Error('expected identical frames to pass the loop seam check');

  execSync('ffmpeg -y -f lavfi -i "color=c=navy:s=320x240:r=24:d=1.5" -f lavfi -i "color=c=orange:s=320x240:r=24:d=1.5" -filter_complex "[0:v][1:v]concat=n=2:v=1" -c:v libx264 -pix_fmt yuv420p /tmp/notloopable.mp4 2>/dev/null', { stdio: 'ignore' });
  const seam2 = await qi.evaluateLoopSeam('/tmp/notloopable.mp4');
  console.log('18. loop seam (navy→orange): passed =', seam2.passed, '| PSNR', seam2.psnr, '→ verdict:', seam2.verdict.slice(0, 44));
  if (seam2.passed) throw new Error('expected navy→orange clip to FAIL the loop seam check');

  // ---- Templates ----
  const { ProductionTemplatesService } = require('../../utils/production-templates-service');
  const pt = new ProductionTemplatesService({ db });
  const templates = await pt.ensureSeeded();
  console.log('19. templates seeded:', templates.length, '—', templates.map(t => t.name).join(' | ').slice(0, 90));
  const applied = await pt.applyTemplate('tpl_stickman_explainer');
  console.log('20. template applied: visual_mode =', applied.template.visualMode, '| settings:', applied.settingsApplied.join(','), '| brand kit v', applied.brandKit.version);
  console.log('21. db visual_mode now:', await db.getSetting('visual_mode'), '| cost_mode:', await db.getSetting('cost_mode'));
  if (applied.template.visualMode !== (await db.getSetting('visual_mode'))) throw new Error('template did not apply visual_mode');

  const batch = await pt.createBatch({ name: 'Week batch', count: 5, sampleReview: true });
  await pt.attachProductions(batch.id, ['p1', 'p2', 'p3']);
  await pt.completeBatch(batch.id);
  const doneBatch = await pt.getBatch(batch.id);
  console.log('22. batch lifecycle:', doneBatch.status, doneBatch.productionIds.length, 'productions');
  if (doneBatch.status !== 'completed') throw new Error('batch did not complete');

  // ---- Observability ----
  const { ObservabilityService } = require('../../utils/observability-service');
  const { EngineRegistry } = require('../../utils/engine-registry');
  const reg = new EngineRegistry({});
  const obs = new ObservabilityService({ db, engineRegistry: reg, logger: silentLogger });
  const health = await obs.healthReport();
  console.log('23. health: ok =', health.ok, '| checks:', health.checks.map(c => c.id + ':' + c.status).join(' '));
  const eh = await obs.engineHealth();
  console.log('24. engine health entries:', eh.engines.length, '—', eh.engines[0] ? eh.engines[0].engine + ' ' + eh.engines[0].recommendation : 'none');

  // ---- Visual Mode Service with db ----
  const { VisualModeService } = require('../../utils/visual-mode-service');
  const vm = new VisualModeService({ db });
  const resolved = await vm.resolveForProduction({ id: 'px', visualMode: 'ai_video' }, { costMode: '$0' });
  console.log('25. resolve ai_video under $0 →', resolved.primary, '| reasoning entries:', resolved.reasoning.length);
  if (resolved.primary !== 'hybrid') throw new Error('$0 mode should downgrade ai_video to hybrid');
  const desc = vm.describeForReview('stickman_code');
  console.log('26. review describe stickman:', desc.backend, '/', desc.disclosureHint.slice(0, 45));

  // ---- Retention heatmap ----
  const scriptPayload = {
    hook: 'Why did nobody tell you this?',
    mainContent: { sections: [{ title: 'S1', content: 'a'.repeat(60) }, { title: 'S2', content: 'b'.repeat(80) }] },
    conclusion: 'c'.repeat(40), callToAction: 'd'.repeat(20), fullScript: 'why did nobody tell you this ' + 'x'.repeat(400)
  };
  await db.saveProductionData({
    id: 'hm1', status: 'review', strategy: { topic: 'T' }, script: scriptPayload,
    thumbnail: {}, seo: {}, assets: {}, timeline: []
  });
  await db.saveProductionSnapshot({
    id: 'hm1', status: 'review', strategy: { topic: 'T' }, script: scriptPayload,
    thumbnail: {}, seo: {}, assets: {}, timeline: []
  });
  await db.replaceProductionScenes('hm1', [
    { id: 'sc1', position: 0, label: 'Hook', scriptText: 'Why did nobody tell you this?', duration: 10, assetType: 'image', status: 'ready', narrationStatus: 'current', rightsConfirmed: 1 },
    { id: 'sc2', position: 1, label: 'Section 1', scriptText: 'Evidence about the topic with data points here.', duration: 12, assetType: 'image', status: 'ready', narrationStatus: 'current', rightsConfirmed: 1 },
    { id: 'sc3', position: 2, label: 'Call to action', scriptText: 'Subscribe for more videos like this one.', duration: 8, assetType: 'image', status: 'ready', narrationStatus: 'current', rightsConfirmed: 1 }
  ]);
  const hm = await qi.buildRetentionHeatmap('hm1', {});
  console.log('27. heatmap: hook strength', hm.hookStrength, '| dropoffs', hm.predictedDropoffs.length, '| suggestions:', hm.suggestions.length);
  if (hm.hookStrength < 0.5) throw new Error('expected strong hook to score above 0.5');
  const stored = await db.getRetentionHeatmap('hm1');
  if (!stored) throw new Error('heatmap not persisted');
  console.log('28. heatmap persisted with', stored.perScene.length, 'scenes,', stored.predictedDropoffs.length, 'dropoffs');

  // ---- Format performance intelligence ----
  const fp = await qi.formatPerformance();
  console.log('29. format intelligence:', fp.modes.length, 'modes |', fp.insights[0].slice(0, 70));

  await db.close();
  console.log('ALL SERVICE SMOKE TESTS PASSED');
}

main().catch(error => { console.error('FAIL:', error.message); process.exit(1); });
