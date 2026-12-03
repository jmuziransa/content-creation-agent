'use strict';

/**
 * System tests for feature backlog v2 services (visual modes, engine
 * registry, cost guardrails, brand kits, voice consents, AI disclosure,
 * distribution, quality insights, templates, observability).
 * Follows the SystemTest pattern: each test throws on failure.
 */

const fs = require('fs').promises;
const os = require('os');
const path = require('path');

const { Database } = require('../database/db');
const { VisualModeService } = require('./visual-mode-service');
const { EngineRegistry } = require('./engine-registry');
const { CostGuardrailService } = require('./cost-guardrail-service');
const { BrandKitService } = require('./brand-kit-service');
const { VoiceConsentService } = require('./voice-consent-service');
const { AIDisclosureService } = require('./ai-disclosure-service');
const { DistributionService } = require('./distribution-service');
const { QualityInsightsService } = require('./quality-insights-service');
const { ProductionTemplatesService } = require('./production-templates-service');
const { ObservabilityService } = require('./observability-service');
const { SceneSandboxService } = require('./scene-sandbox-service');
const { TranscriptionReadbackService } = require('./transcription-readback-service');
const { TrendModeMatcher } = require('./trend-mode-matcher');
const { MusicSFXService } = require('./music-sfx-service');
const { SchedulingPolicyService } = require('./scheduling-policy-service');
const { PostPublishMonitor } = require('./post-publish-monitor');
const { listRecipes } = require('./channel-recipes');

class FeatureBacklogTests {
  constructor() {
    this.db = null;
    this.tmpDir = null;
  }

  async setup() {
    this.tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-tests-'));
    this.db = new Database({ dbPath: path.join(this.tmpDir, 'test.db') });
    await this.db.initialize();
  }

  async teardown() {
    if (this.db && this.db.close) await this.db.close().catch(() => {});
    if (this.tmpDir) await fs.rm(this.tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  async testVisualModeSpectrum() {
    const svc = new VisualModeService({ db: this.db });
    const modes = svc.listModes();
    if (modes.length < 12) throw new Error(`expected ≥12 visual modes, got ${modes.length}`);
    for (const required of ['stock_slideshow', 'ai_video', 'kinetic', 'stickman_code', 'satisfying_process', 'ambient_loop', 'programmatic', 'paper_explainer']) {
      if (!svc.isValidMode(required)) throw new Error(`missing visual mode: ${required}`);
    }
    const chain = svc.fallbackChain('ai_video');
    if (!chain.includes('stock_slideshow')) throw new Error('fallback chain must terminate at the free stock path');
    const resolved = await svc.resolveForProduction({ id: 't1', visualMode: 'ai_video' }, { costMode: '$0' });
    if (resolved.primary !== 'hybrid') throw new Error('$0 mode must downgrade ai_video to hybrid');
    if (resolved.generativeVideo.enabled) throw new Error('$0 mode must disable paid generative video');
    const desc = svc.describeForReview('stickman_code');
    if (!desc.backend || !desc.disclosureHint) throw new Error('review description incomplete');
  }

  async testEngineRegistryAndDeterminism() {
    const registry = new EngineRegistry({ db: this.db });
    const engines = registry.listEngines();
    if (!engines.some(e => e.id === 'ffmpeg-kinetic' && e.available)) throw new Error('built-in engine must be available');
    const bad = registry.analyzeDeterminism('const a = Date.now(); const b = Math.random(); requestAnimationFrame(x);');
    if (bad.deterministic) throw new Error('non-deterministic source must be flagged');
    if (bad.violations.length < 3) throw new Error('expected all three violations to be detected');
    const good = registry.analyzeDeterminism('const frame = n => n * 2 + 1;');
    if (!good.deterministic) throw new Error('deterministic source must pass');

    const selection = await registry.selectCodeEngine('math_animation');
    if (!selection.engine) throw new Error('engine selection returned nothing');
    if (!selection.candidates.length) throw new Error('selection must report candidate reasons');

    // Compile + render a real stickman scene
    const spec = JSON.stringify({
      kind: 'stickman', durationSeconds: 1, width: 320, height: 180, fps: 12,
      background: '#101820', accent: '#ffd166',
      character: { headRadius: 12 },
      caption: { text: 'test', fontSize: 24 }
    });
    const report = await registry.compileScene(spec, 'ffmpeg-kinetic', { productionId: 'tests', sceneId: 's1' });
    if (!report.syntaxOk || report.rejected) throw new Error('clean spec must compile');
    const out = await registry.renderScene(report, { productionId: 'tests', sceneId: 's1', outputPath: path.join(this.tmpDir, 's1.mp4') });
    const stats = await fs.stat(out.outputPath);
    if (stats.size < 1000) throw new Error('rendered scene MP4 is too small to be real');
  }

  async testCostGuardrails() {
    const svc = new CostGuardrailService({ db: this.db, logger: { warn: () => {} } });
    const allowance = await svc.authorizeCall({ category: 'tts', provider: 'elevenlabs', operation: 'narration', estimatedUnits: 5, unitType: 'second', productionId: 'cg1' });
    if (allowance.estimatedCost <= 0) throw new Error('allowance must carry an estimated cost');
    await svc.recordCall({ category: 'tts', provider: 'elevenlabs', operation: 'narration', units: 5, unitType: 'second', productionId: 'cg1' });

    // hard budget intercept
    await svc.setBudget('tts', 0.001);
    let blocked = false;
    try {
      await svc.authorizeCall({ category: 'tts', provider: 'elevenlabs', operation: 'narration', estimatedUnits: 10, unitType: 'second', productionId: 'cg1' });
    } catch (error) {
      blocked = /budget/i.test(error.message);
    }
    if (!blocked) throw new Error('over-budget call must be refused before it runs');

    // $0 mode runtime enforcement
    await this.db.setSetting('cost_mode', '$0');
    let zeroBlocked = false;
    try {
      await svc.authorizeCall({ category: 'generative_video', provider: 'kling', operation: 'clip', estimatedUnits: 5, unitType: 'second' });
    } catch (error) {
      zeroBlocked = /\$0 mode/i.test(error.message);
    }
    if (!zeroBlocked) throw new Error('$0 mode must refuse paid calls at runtime');
    await this.db.setSetting('cost_mode', 'standard');

    const report = await svc.productionCostReport('cg1');
    if (report.total <= 0) throw new Error('cost report must include recorded calls');
    const entries = await this.db.listCostEntries({ productionId: 'cg1' });
    if (entries.length < 2) throw new Error('journal must include blocked + recorded entries');
  }

  async testBrandKits() {
    const svc = new BrandKitService({ db: this.db });
    const kit = await svc.createKit({ name: 'Test Kit', palette: { primary: '#101820' }, fonts: { primary: 'Inter' }, styleTags: ['dark'] });
    const updated = await svc.updateKit(kit.id, { styleTags: ['dark', 'cinematic'] });
    if (updated.version <= kit.version) throw new Error('kit updates must bump the version');
    const compliance = svc.checkAssetCompliance({ palette: ['#101820', '#ff00ff'], font: 'Comic Sans', textWords: 9 }, updated, { assetKind: 'thumbnail' });
    if (compliance.compliant !== true || compliance.violations.length < 2) throw new Error('off-brand asset must be flagged');
    const snapshot = await svc.snapshotForProduction('bk-prod');
    if (!snapshot || snapshot.kitVersion !== updated.version) throw new Error('production snapshot must pin the current kit version');
    try {
      await svc.createKit({ name: 'Bad', palette: { primary: 'red' } });
      throw new Error('invalid hex color must be rejected');
    } catch (error) {
      if (!/hex/i.test(error.message)) throw error;
    }
  }

  async testVoiceConsentLedger() {
    const svc = new VoiceConsentService({ db: this.db });
    await svc.grantConsent({ voiceId: 'voice-test', ownerName: 'Owner', scopeChannels: ['ch-a'], scopeContentTypes: ['explainer'] });
    const auth = await svc.authorizeVoice('voice-test', { channelId: 'ch-a', contentType: 'explainer' });
    if (!auth.watermarkRequired) throw new Error('consent must require watermarking');
    let scopeBlocked = false;
    try {
      await svc.authorizeVoice('voice-test', { channelId: 'ch-b' });
    } catch (error) {
      scopeBlocked = /scope/i.test(error.message);
    }
    if (!scopeBlocked) throw new Error('out-of-scope channel must be blocked');
    await svc.revokeConsent('voice-test', 'owner request');
    const state = await svc.reviewConsentState('voice-test', {});
    if (!state.blocksApproval) throw new Error('revoked consent must block approval');
    const cap = svc.engineSupportsCloning('elevenlabs');
    if (!cap.supportsCloning) throw new Error('elevenlabs cloning capability must be declared');
    const noClone = svc.engineSupportsCloning('piper');
    if (noClone.supportsCloning) throw new Error('piper must declare no cloning support');
  }

  async testAIDisclosure() {
    const svc = new AIDisclosureService({ db: this.db });
    const aiVideo = await svc.decideForProduction({ id: 'disc-1', visualMode: 'ai_video', containsSyntheticMedia: true });
    if (!aiVideo.disclosureRequired) throw new Error('photorealistic generative video must require disclosure');
    if (!aiVideo.reasoning.length) throw new Error('decision must include reasoning');
    const stickman = await svc.decideForProduction({ id: 'disc-2', visualMode: 'stickman_code', containsSyntheticMedia: false });
    if (stickman.disclosureRequired) throw new Error('stickman animation must not require the pre-upload label');
    const stored = await this.db.getAIDisclosureDecision('disc-1');
    if (!stored || stored.disclosureRequired !== true) throw new Error('decision must persist');
    const overridden = await svc.overrideDecision('disc-2', { required: true, reason: 'transparency policy' });
    if (!overridden.overrideReason) throw new Error('override reason must be logged');
    try {
      await svc.overrideDecision('disc-2', { required: false, reason: '' });
      throw new Error('override without reason must be rejected');
    } catch (error) {
      if (!/reason/i.test(error.message)) throw error;
    }
  }

  async testDistributionAdapters() {
    const svc = new DistributionService({ db: this.db, logger: { warn: () => {} } });
    const adapters = svc.listAdapters();
    if (!adapters.some(a => a.id === 'postiz')) throw new Error('postiz adapter must be registered');
    if (!adapters.some(a => a.id === 'native' && a.configured)) throw new Error('native adapter must be configured');
    const invalid = svc.validatePush('tiktok', { aspectRatio: '16:9', durationSeconds: 700 });
    if (invalid.valid) throw new Error('16:9 long-form must be rejected for TikTok');
    const draft = await svc.createDraft({ productionId: 'dist-1', target: 'x', adapterId: 'typefully', permission: 'draft', pack: { caption: 'hello', thread: { posts: ['one', 'two'] }, assets: { recommendedVideoPath: '/tmp/v.mp4' } } });
    if (draft.status !== 'draft') throw new Error('created record must start as draft');
    try {
      await svc.createDraft({ productionId: 'dist-1', target: 'x', adapterId: 'nope', permission: 'draft', pack: {} });
      throw new Error('unknown adapter must be rejected');
    } catch (error) {
      if (!/adapter/i.test(error.message)) throw error;
    }
    try {
      await svc.createDraft({ productionId: 'dist-1', target: 'x', adapterId: 'typefully', permission: 'publish', pack: {} });
    } catch (error) {
      if (!/permission/i.test(error.message)) throw error;
    }
  }

  async testQualityInsights() {
    const svc = new QualityInsightsService({ db: this.db, logger: { warn: () => {} } });
    // Build a loopable and a non-loopable clip with FFmpeg directly
    const loopClip = path.join(this.tmpDir, 'loop.mp4');
    const cutClip = path.join(this.tmpDir, 'cut.mp4');
    const { execFile } = require('child_process');
    const ffmpeg = require('./ffmpeg').getFFmpegPath();
    await new Promise((resolve, reject) => execFile(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'color=c=navy:s=160x120:r=12:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', loopClip], err => err ? reject(err) : resolve()));
    await new Promise((resolve, reject) => execFile(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'color=c=navy:s=160x120:r=12:d=0.5', '-f', 'lavfi', '-i', 'color=c=orange:s=160x120:r=12:d=0.5', '-filter_complex', '[0:v][1:v]concat=n=2:v=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', cutClip], err => err ? reject(err) : resolve()));

    const good = await svc.evaluateLoopSeam(loopClip);
    if (!good.passed) throw new Error('uniform clip must pass the loop seam check');
    const bad = await svc.evaluateLoopSeam(cutClip);
    if (bad.passed) throw new Error('navy→orange clip must fail the seam check');
    if (!bad.recommendation) throw new Error('failing seam must recommend cross-fade');
  }

  async testTemplatesAndBatch() {
    const svc = new ProductionTemplatesService({ db: this.db });
    const templates = await svc.ensureSeeded();
    if (templates.length < 6) throw new Error(`expected ≥6 templates, got ${templates.length}`);
    const applied = await svc.applyTemplate('tpl_stickman_explainer');
    if ((await this.db.getSetting('visual_mode')) !== 'stickman_code') throw new Error('template must apply the visual mode');
    if (!applied.brandKit) throw new Error('template must provision a brand kit skeleton');
    const batch = await svc.createBatch({ name: 'b', count: 2 });
    if (!batch.id) throw new Error('batch creation failed');
    await svc.attachProductions(batch.id, ['p1', 'p2']);
    await svc.completeBatch(batch.id);
    const done = await svc.getBatch(batch.id);
    if (done.status !== 'completed' || done.productionIds.length !== 2) throw new Error('batch lifecycle broken');
    try {
      await svc.createBatch({ name: 'bad', count: 0 });
      throw new Error('count 0 must be rejected');
    } catch (error) {
      if (!/between 1 and 20/i.test(error.message)) throw error;
    }
  }

  async testObservability() {
    const engines = new EngineRegistry({});
    const svc = new ObservabilityService({ db: this.db, engineRegistry: engines, logger: { info: () => {} } });
    const report = await svc.healthReport();
    if (!report.checks.some(c => c.id === 'database' && c.status === 'pass')) throw new Error('database check must pass');
    if (!report.checks.some(c => c.id === 'hardware')) throw new Error('hardware probe must be reported');
    const engineHealth = await svc.engineHealth();
    if (!Array.isArray(engineHealth.engines)) throw new Error('engine health must return a list');
  }

  async testRecipeVisualModes() {
    const recipes = listRecipes();
    if (recipes.length < 9) throw new Error(`expected ≥9 recipes, got ${recipes.length}`);
    for (const recipe of recipes) {
      if (!recipe.visualMode) throw new Error(`recipe ${recipe.id} is missing a visualMode default`);
    }
    const stickman = recipes.find(r => r.id === 'stickman-explainer');
    if (!stickman || stickman.visualMode !== 'stickman_code') throw new Error('stickman recipe must use stickman_code mode');
  }

  // ---- Session-2 services ----

  async testSceneSandbox() {
    const sandbox = new SceneSandboxService({});
    const spec = JSON.stringify({ kind: 'stickman', durationSeconds: 1, width: 320, height: 180, fps: 12, background: '#101820', accent: '#ffd166', character: { headRadius: 12 }, caption: { text: 'hi', fontSize: 20 } });
    const compile = await sandbox.compileInSandbox(spec, 'ffmpeg-kinetic', {});
    if (!compile.syntaxOk) throw new Error('sandbox compile must succeed');
    if (!compile.determinism.deterministic) throw new Error('sandbox compile must pass the determinism gate');
    const render = await sandbox.renderInSandbox(spec, 'ffmpeg-kinetic', { sceneId: 't_sb' });
    const stats = await fs.stat(render.outputPath);
    if (stats.size < 1000) throw new Error('sandbox render must produce a real MP4');
    const audit = await sandbox.determinismAudit(spec, 'ffmpeg-kinetic', {});
    if (!audit.stable) throw new Error('two renders must hash identically (deterministic engine)');
  }

  async testTranscriptionReadback() {
    const svc = new TranscriptionReadbackService({});
    const status = svc.backendStatus();
    if (status.configured) throw new Error('with no backend env vars, status must be not configured');
    const stubPath = path.join(this.tmpDir, 'stub-audio.wav');
    await fs.writeFile(stubPath, 'stub');
    const result = await svc.readBack({ audioPath: stubPath, scriptText: 'anything' });
    if (result.status !== 'not_configured') throw new Error('read-back must report not_configured honestly');
    const cmp = svc.compareTranscriptToScript('the ancient city fell suddennly', 'The ancient city fell suddenly');
    if (cmp.coverage >= 1) throw new Error('mispronunciation must reduce coverage');
    if (!cmp.issues.length) throw new Error('near-miss word must be flagged');
  }

  async testTrendMatcher() {
    const matcher = new TrendModeMatcher({});
    const satisfying = matcher.match('pressure washing restoration timelapse satisfying');
    if (satisfying.visualMode !== 'satisfying_process') throw new Error('restoration keywords must match satisfying_process');
    if (!satisfying.recipeId) throw new Error('satisfying match must point at a recipe');
    const paper = matcher.match('new LLM attention mechanism paper explained');
    if (paper.visualMode !== 'paper_explainer') throw new Error('paper keywords must match paper_explainer');
    const ambient = matcher.match('sleep rain fireplace ambience loop');
    if (ambient.visualMode !== 'ambient_loop') throw new Error('sleep/ambience keywords must match ambient_loop');
    const none = matcher.match('zzz qqq xyz');
    if (none.matched !== false) throw new Error('no-signal input must report an honest no-match');
    if (!none.reason) throw new Error('no-match must carry a reason');
  }

  async testMusicSFX() {
    const svc = new MusicSFXService({});
    const moods = svc.listMoods();
    if (moods.length < 6) throw new Error('expected the curated mood catalog (6 moods)');
    const sleep = moods.find(m => m.id === 'sleep_ambient');
    if (!sleep || !sleep.muteByDesign) throw new Error('sleep mood must be muted by design');
    const ambientMatch = svc.matchMood({ visualMode: 'ambient_loop' });
    if (!ambientMatch.mood || ambientMatch.mood.id !== 'sleep_ambient') throw new Error('ambient_loop must match the sleep mood');
    const unconfigured = await svc.resolveTrack('curious_ambient');
    if (unconfigured.status !== 'unconfigured') throw new Error('missing track env must report unconfigured, not invent a file');
    const duck = svc.duckingProfile('tense_underscore');
    if (duck.ratio !== 8) throw new Error('tense underscore must duck hardest');
    const sfx = svc.sfxPlan('stickman_beat');
    if (!sfx.length) throw new Error('stickman scenes must have SFX presets');
  }

  async testSchedulingPolicy() {
    const policy = new SchedulingPolicyService({ db: this.db });
    const slot = await policy.suggestNextSlot({ contentType: 'long_form' });
    if (!slot.publishTime || !slot.basis) throw new Error('slot suggestion must include a basis');
    const cadence = await policy.checkCadence({ newProduction: { strategy: { contentPillars: ['Restoration'] }, visualMode: 'satisfying_process' }, windowDays: 7 });
    if (cadence.ok !== true || !Array.isArray(cadence.violations)) throw new Error('cadence check must pass with an empty schedule and report violations structure');
    const evergreen = await policy.suggestEvergreenSlot({});
    const twoWeeksOut = Date.now() + 13 * 86400000;
    if (new Date(evergreen.publishTime).getTime() < twoWeeksOut) throw new Error('evergreen slots must be scheduled far ahead');
    const window = await policy.reserveRenderWindow({ publishTime: new Date(Date.now() + 3600000).toISOString(), engines: ['blender', 'manim'] });
    if (window.reservedMinutes !== 40) throw new Error('blender+manim must reserve 40 minutes');
    const delayed = await policy.reserveRenderWindow({ publishTime: new Date(Date.now() + 300000).toISOString(), engines: ['blender'], renderDelayMinutes: 30 });
    if (!delayed.recomputedPublishTime) throw new Error('delayed render must recompute a feasible publish time');
  }

  async testPostPublishMonitor() {
    const monitor = new PostPublishMonitor({ db: this.db });
    let refused = false;
    try {
      await monitor.report('never_published_prod');
    } catch (error) {
      refused = /not published/i.test(error.message);
    }
    if (!refused) throw new Error('monitor must refuse to report on unpublished productions');
    const scan = await monitor.scanRecent({ maxAgeHours: 24, limit: 5 });
    if (!Array.isArray(scan.reports) || typeof scan.checked !== 'number') throw new Error('scan must return a structured summary');
  }

  list() {
    return [
      { name: 'Visual Mode Spectrum (backlog 0)', test: () => this.testVisualModeSpectrum() },
      { name: 'Engine Registry + Determinism (backlog 0.2/10.5)', test: () => this.testEngineRegistryAndDeterminism() },
      { name: 'Cost Guardrails + $0 Mode (backlog 4.3/10.4)', test: () => this.testCostGuardrails() },
      { name: 'Brand Kits + Snapshots (backlog 2.2)', test: () => this.testBrandKits() },
      { name: 'Voice Consent Ledger (backlog 2.3 v2)', test: () => this.testVoiceConsentLedger() },
      { name: 'AI Disclosure Automation (backlog 7.1 v2)', test: () => this.testAIDisclosure() },
      { name: 'Distribution Adapters (backlog 1.3 v2)', test: () => this.testDistributionAdapters() },
      { name: 'Loop Seam Scoring (backlog 2.8 v2)', test: () => this.testQualityInsights() },
      { name: 'Templates + Batch Production (backlog 4.4/4.5)', test: () => this.testTemplatesAndBatch() },
      { name: 'Observability Health (backlog 10.6)', test: () => this.testObservability() },
      { name: 'Recipe Visual Modes (backlog 0.2)', test: () => this.testRecipeVisualModes() },
      { name: 'Scene Sandbox Boundary (backlog 10.1/10.5)', test: () => this.testSceneSandbox() },
      { name: 'Transcription Read-Back (backlog 6.2)', test: () => this.testTranscriptionReadback() },
      { name: 'Trend → Mode Matcher (backlog 3.4)', test: () => this.testTrendMatcher() },
      { name: 'Music & SFX Mood Library (backlog 2.4)', test: () => this.testMusicSFX() },
      { name: 'Scheduling Policy (backlog 7.2)', test: () => this.testSchedulingPolicy() },
      { name: 'First-24h Monitor (backlog 7.4)', test: () => this.testPostPublishMonitor() }
    ];
  }
}

module.exports = { FeatureBacklogTests };
