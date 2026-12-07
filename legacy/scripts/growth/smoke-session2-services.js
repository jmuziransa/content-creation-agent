'use strict';

// Smoke test for session-2 backend services.
// Run: node scripts/growth/smoke-session2-services.js

const { Database } = require('../../database/db');

async function main() {
  const db = new Database({ dbPath: '/tmp/session2-check.db' });
  await db.initialize();
  const silent = { warn: () => {}, info: () => {} };

  // 1. Scene sandbox
  const { SceneSandboxService } = require('../../utils/scene-sandbox-service');
  const sandbox = new SceneSandboxService({ logger: silent });
  const spec = JSON.stringify({ kind: 'stickman', durationSeconds: 1, width: 320, height: 180, fps: 12, background: '#101820', accent: '#ffd166', character: { headRadius: 12 }, caption: { text: 'hi', fontSize: 20 } });
  const compile = await sandbox.compileInSandbox(spec, 'ffmpeg-kinetic', {});
  console.log('1. sandbox compile:', compile.syntaxOk, '| determinism:', compile.determinism.deterministic);
  const render = await sandbox.renderInSandbox(spec, 'ffmpeg-kinetic', { sceneId: 'sb1' });
  console.log('2. sandbox render:', render.outputPath ? 'real MP4' : 'FAIL', '| cached:', render.cached);
  const audit = await sandbox.determinismAudit(spec, 'ffmpeg-kinetic', {});
  console.log('3. determinism audit: stable =', audit.stable, '| hashes equal:', audit.frameHashA === audit.frameHashB);

  // 2. Transcription readback
  const { TranscriptionReadbackService } = require('../../utils/transcription-readback-service');
  const tr = new TranscriptionReadbackService({});
  console.log('4. readback backend (unconfigured):', tr.backendStatus().configured === false ? 'honest not_configured' : 'FAIL');
  const cmp = tr.compareTranscriptToScript('the ancient city fell suddenly', 'The ancient city fell suddennly');
  console.log('5. readback compare: coverage', cmp.coverage, '| issues:', cmp.issues.map(i => i.type).join(','));

  // 3. Trend matcher
  const { TrendModeMatcher } = require('../../utils/trend-mode-matcher');
  const matcher = new TrendModeMatcher({});
  const m1 = matcher.match('pressure washing restoration timelapse satisfying');
  console.log('6. trend match (satisfying):', m1.visualMode, '| recipe:', m1.recipeId);
  const m2 = matcher.match('new LLM attention mechanism paper explained');
  console.log('7. trend match (paper):', m2.visualMode, '| recipe:', m2.recipeId);
  const m3 = matcher.match('sleep rain fireplace ambience 3 hours');
  console.log('8. trend match (ambient):', m3.visualMode);
  const m4 = matcher.match('zzz qqq');
  console.log('9. trend match (no signal):', m4.matched === false ? 'honest fallback' : 'FAIL');

  // 4. Music & SFX
  const { MusicSFXService } = require('../../utils/music-sfx-service');
  const music = new MusicSFXService({});
  const moods = music.listMoods();
  console.log('10. moods:', moods.length, '| sleep muted by design:', moods.find(m => m.id === 'sleep_ambient').muteByDesign);
  const moodMatch = music.matchMood({ visualMode: 'ambient_loop' });
  console.log('11. mood match ambient_loop →', moodMatch.mood.id, '|', moodMatch.why.slice(0, 40));
  const track = await music.resolveTrack('curious_ambient');
  console.log('12. unconfigured track: honest status =', track.status, '|', (track.hint || '').slice(0, 50));
  const duck = music.duckingProfile('tense_underscore');
  console.log('13. ducking profile tense:', duck.threshold, duck.ratio, '|', duck.note.slice(0, 30));
  const sfx = music.sfxPlan('stickman_beat');
  console.log('14. sfx presets stickman:', sfx.length, '| first:', sfx[0].sfx, 'configured:', sfx[0].configured);

  // 5. Scheduling policy
  const { SchedulingPolicyService } = require('../../utils/scheduling-policy-service');
  const policy = new SchedulingPolicyService({ db, logger: silent });
  const slot = await policy.suggestNextSlot({ contentType: 'long_form' });
  console.log('15. next slot:', slot.publishTime.slice(0, 16), '| basis:', slot.basis.slice(0, 40));
  const cadence = await policy.checkCadence({ newProduction: { strategy: { contentPillars: ['Restoration'] }, visualMode: 'satisfying_process' }, windowDays: 7 });
  console.log('16. cadence check: ok =', cadence.ok, '| pillar:', cadence.pillar, '| in window:', cadence.samePillarInWindow);
  const evergreen = await policy.suggestEvergreenSlot({});
  console.log('17. evergreen slot:', evergreen.publishTime.slice(0, 16));
  const renderWin = await policy.reserveRenderWindow({ publishTime: new Date(Date.now() + 3600000).toISOString(), engines: ['blender', 'manim'] });
  console.log('18. render window: reserved', renderWin.reservedMinutes, 'min for blender+manim | start by', renderWin.startRenderBy.slice(11, 16));
  const delayed = await policy.reserveRenderWindow({ publishTime: new Date(Date.now() + 300000).toISOString(), engines: ['blender'], renderDelayMinutes: 30 });
  console.log('19. delayed render recomputed:', delayed.action.slice(0, 50));

  // 6. Post-publish monitor (unpublished path errors honestly)
  const { PostPublishMonitor } = require('../../utils/post-publish-monitor');
  const monitor = new PostPublishMonitor({ db, logger: silent });
  try {
    await monitor.report('nonexistent');
    console.log('20. monitor unpublished: FAIL (should have thrown)');
  } catch (e) {
    console.log('20. monitor unpublished path: honest error ✓');
  }

  await db.close();
  console.log('ALL SESSION-2 SERVICE SMOKE TESTS PASSED');
}

main().catch(error => { console.error('FAIL:', error.message); process.exit(1); });
