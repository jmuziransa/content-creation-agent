#!/usr/bin/env node
'use strict';

require('dotenv').config();
const { version } = require('../package.json');
const { Database } = require('../database/db');
const { CredentialManager } = require('../utils/credential-manager');
const { listRecipes, applyRecipeToGeneration } = require('../utils/channel-recipes');
const { SourceIngestService } = require('../utils/source-ingest-service');
const { ExportPackService } = require('../utils/export-pack-service');
const { RunReceiptService } = require('../utils/run-receipt-service');
const { OpportunityRadarService } = require('../utils/opportunity-radar-service');
const { ShortsRepurposingService } = require('../utils/shorts-repurposing-service');
const { VisualModeService } = require('../utils/visual-mode-service');
const { EngineRegistry } = require('../utils/engine-registry');
const { CostGuardrailService } = require('../utils/cost-guardrail-service');
const { BrandKitService } = require('../utils/brand-kit-service');
const { VoiceConsentService } = require('../utils/voice-consent-service');
const { AIDisclosureService } = require('../utils/ai-disclosure-service');
const { DistributionService } = require('../utils/distribution-service');
const { QualityInsightsService } = require('../utils/quality-insights-service');
const { ObservabilityService } = require('../utils/observability-service');

const PROTOCOL_VERSION = '2024-11-05';

const MCP_TOOLS = [
  {
    name: 'get_pipeline_status',
    description: 'Inspect productions awaiting review, scheduled uploads, recent generation jobs, and production readiness.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Maximum productions to return (default 10)' }
      }
    }
  },
  {
    name: 'list_channel_recipes',
    description: 'List built-in viral channel recipes (faceless documentary, AI digest, Shorts storytime, GitHub explainer, trivia quiz).',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'ingest_source_url',
    description: 'Fetch and structure a GitHub repo, blog post, or article into a video topic brief and verified Evidence Desk source.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Public http/https URL (GitHub repository, release notes, or article)' }
      },
      required: ['url']
    }
  },
  {
    name: 'create_content_idea',
    description: 'Add a researched topic or ingested brief into the editorial idea backlog for human review.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Video topic (<= 200 chars)' },
        angle: { type: 'string', description: 'Distinctive editorial angle' },
        rationale: { type: 'string', description: 'Why viewers will watch this now' },
        style: { type: 'string', enum: ['explainer', 'tutorial', 'list', 'review', 'story'] }
      },
      required: ['topic']
    }
  },
  {
    name: 'propose_shorts',
    description: 'Propose 1-5 vertical 9:16 Short drafts with kinetic captions from an existing production without spending AI credits.',
    inputSchema: {
      type: 'object',
      properties: {
        productionId: { type: 'string', description: 'Existing production ID' },
        count: { type: 'number', description: 'Number of Short drafts (1-5, default 3)' },
        captionStyle: { type: 'string', enum: ['kinetic-pop', 'karaoke-bold', 'clean-bottom', 'classic-srt'] }
      },
      required: ['productionId']
    }
  },
  {
    name: 'build_export_pack',
    description: 'Build a multi-platform export pack (YouTube Shorts, TikTok, Instagram Reels, X Thread, LinkedIn) for a production.',
    inputSchema: {
      type: 'object',
      properties: {
        productionId: { type: 'string', description: 'Production ID' }
      },
      required: ['productionId']
    }
  },
  {
    name: 'get_run_receipt',
    description: 'Generate a truthful Run Receipt card (duration, Shorts count, models, cost, provenance verification, SVG + Markdown) for a production.',
    inputSchema: {
      type: 'object',
      properties: {
        productionId: { type: 'string', description: 'Production ID' }
      },
      required: ['productionId']
    }
  },
  {
    name: 'list_opportunities',
    description: 'List scored Content Opportunity Radar items (including competitor viral outliers and audience requests).',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'Filter by status (discovered, approved, dismissed, all)' },
        limit: { type: 'number', description: 'Maximum items to return' }
      }
    }
  },
  {
    name: 'check_retention',
    description: 'Read stored scene-aware audience retention snapshots.',
    inputSchema: {
      type: 'object',
      properties: {
        videoId: { type: 'string', description: 'Optional YouTube video ID filter' },
        limit: { type: 'number', description: 'Maximum snapshots to return' }
      }
    }
  },
  {
    name: 'generate_strategy',
    description: 'Generate a structured strategy brief from a topic or channel recipe (never auto-publishes).',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Optional video topic' },
        recipeId: { type: 'string', description: 'Optional built-in recipe ID' },
        targetAudience: { type: 'string', description: 'Target audience description' }
      }
    }
  },
  {
    name: 'get_content_calendar',
    description: 'Get upcoming scheduled releases and queued editorial ideas.',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'number', description: 'Number of days ahead (default 14)' }
      }
    }
  },
  {
    name: 'set_visual_mode',
    description: 'Set the channel visual production mode (stock_slideshow, hybrid, stickman_code, kinetic, satisfying_process, ambient_loop, programmatic, paper_explainer, ai_video, ...).',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', description: 'Visual mode ID' }
      },
      required: ['mode']
    }
  },
  {
    name: 'list_code_engines',
    description: 'List available code/motion engines with availability, licenses, and hardware needs.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'select_code_engine',
    description: 'Select the best code engine for a scene type given the current hardware profile (hardware-aware, no silent degradation).',
    inputSchema: {
      type: 'object',
      properties: {
        sceneType: { type: 'string', description: 'Scene type (math_animation, charts, stickman_beat, text_motion, ...)' }
      },
      required: ['sceneType']
    }
  },
  {
    name: 'compile_scene',
    description: 'Compile scene code/spec with an engine: validates syntax and runs the determinism static analysis (rejects Date.now / Math.random / requestAnimationFrame).',
    inputSchema: {
      type: 'object',
      properties: {
        sceneSource: { type: 'string', description: 'Scene source (code or JSON spec)' },
        engine: { type: 'string', description: 'Engine ID (default ffmpeg-kinetic)' }
      },
      required: ['sceneSource']
    }
  },
  {
    name: 'render_scene',
    description: 'Render a compiled scene spec into a real partial MP4 via the built-in engine (deterministic frame cache keyed by spec hash).',
    inputSchema: {
      type: 'object',
      properties: {
        spec: { type: 'string', description: 'Scene JSON spec (kind, durationSeconds, caption, character, beats)' },
        sceneId: { type: 'string', description: 'Scene ID for output naming' }
      },
      required: ['spec']
    }
  },
  {
    name: 'generate_code_scene',
    description: 'Generate a scene-as-code spec for a scene type (stickman, kinetic_text, process_overlay) with determinism checks built in.',
    inputSchema: {
      type: 'object',
      properties: {
        sceneType: { type: 'string', description: 'One of stickman_beat, text_motion, process_overlay' },
        captionText: { type: 'string', description: 'Optional caption text to burn' },
        durationSeconds: { type: 'number', description: 'Scene duration (default 4s)' }
      },
      required: ['sceneType']
    }
  },
  {
    name: 'render_stickman_preview',
    description: 'Render a quick procedural stickman preview MP4 (2s, built-in engine, $0).',
    inputSchema: {
      type: 'object',
      properties: {
        caption: { type: 'string', description: 'Optional caption' }
      }
    }
  },
  {
    name: 'check_loop_quality',
    description: 'Evaluate seamless-loop seam quality of a clip (PSNR-based seam score; recommends cross-fade when visible).',
    inputSchema: {
      type: 'object',
      properties: {
        clipPath: { type: 'string', description: 'Path to the clip to score' }
      },
      required: ['clipPath']
    }
  },
  {
    name: 'get_production_cost_report',
    description: 'Per-production cost journal report: totals by category, blocked calls, and unit prices.',
    inputSchema: {
      type: 'object',
      properties: {
        productionId: { type: 'string', description: 'Production ID' }
      },
      required: ['productionId']
    }
  },
  {
    name: 'set_cost_budget',
    description: 'Set a hard monthly budget cap for a cost category (text, image, tts, generative_video, translation).',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Cost category' },
        capAmount: { type: 'number', description: 'Monthly cap in USD (0 disables paid calls for the category)' }
      },
      required: ['category', 'capAmount']
    }
  },
  {
    name: 'check_voice_consent',
    description: 'Check the consent ledger state for a voice ID (active / revoked / scope mismatch).',
    inputSchema: {
      type: 'object',
      properties: {
        voiceId: { type: 'string', description: 'Voice ID to check' }
      },
      required: ['voiceId']
    }
  },
  {
    name: 'suggest_ai_disclosure',
    description: 'Compute the YouTube altered-content disclosure decision for a production (photorealistic + meaningfully altered policy) with reasoning.',
    inputSchema: {
      type: 'object',
      properties: {
        productionId: { type: 'string', description: 'Production ID' }
      },
      required: ['productionId']
    }
  },
  {
    name: 'evaluate_loop_seam',
    description: 'Alias of check_loop_quality: PSNR seam score for a clip at a given path.',
    inputSchema: {
      type: 'object',
      properties: {
        clipPath: { type: 'string', description: 'Path to the clip' }
      },
      required: ['clipPath']
    }
  },
  {
    name: 'transcribe_narration',
    description: 'Stub read-back validation entry: reports transcription readiness for narration files (faster-whisper wiring is optional).',
    inputSchema: {
      type: 'object',
      properties: {
        audioPath: { type: 'string', description: 'Narration audio path' }
      },
      required: ['audioPath']
    }
  },
  {
    name: 'draft_distribution_pack',
    description: 'Create a distribution DRAFT for a production and target (postiz/typefully/buffer/native). Drafts never publish by default.',
    inputSchema: {
      type: 'object',
      properties: {
        productionId: { type: 'string', description: 'Production ID' },
        target: { type: 'string', description: 'One of tiktok, instagram_reels, youtube_shorts, x, linkedin, facebook_reels' },
        adapterId: { type: 'string', description: 'Adapter ID (postiz, typefully, buffer, native)' },
        permission: { type: 'string', enum: ['draft', 'schedule', 'publish'], description: 'Permission level (default draft)' }
      },
      required: ['productionId', 'target']
    }
  },
  {
    name: 'list_channel_brand_kits',
    description: 'List brand kits (palette, fonts, style tags, character bible) with versions.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'get_quality_report',
    description: 'Get quality/observability: engine health aggregation and the hardware capability probe.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'run_full_pipeline',
    description: 'Submit a full generation pipeline run for a topic (creates a job; human approval still gates publishing).',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Video topic' },
        style: { type: 'string', description: 'Content style' },
        length: { type: 'string', description: 'short, medium, or long' }
      },
      required: ['topic']
    }
  },
  {
    name: 'transcribe_narration_v2',
    description: 'Word-level read-back comparison of narration audio vs the script (whisper.cpp when configured; reports not_configured honestly otherwise).',
    inputSchema: {
      type: 'object',
      properties: {
        audioPath: { type: 'string', description: 'Narration audio path' },
        scriptText: { type: 'string', description: 'Original script text to compare against' }
      },
      required: ['audioPath']
    }
  },
  {
    name: 'match_trend_to_mode',
    description: 'Match a trend/topic signal to the recommended recipe + visual mode with keyword reasoning and alternates.',
    inputSchema: {
      type: 'object',
      properties: {
        trendText: { type: 'string', description: 'Trend topic, keywords, or brief title' }
      },
      required: ['trendText']
    }
  },
  {
    name: 'plan_music_mood',
    description: 'Match a recipe/script context to a license-safe music mood with ducking profile and SFX trigger plan.',
    inputSchema: {
      type: 'object',
      properties: {
        visualMode: { type: 'string', description: 'Production visual mode' },
        scriptHint: { type: 'string', description: 'Optional script/topic hint' }
      }
    }
  },
  {
    name: 'suggest_publish_slot',
    description: 'Suggest the next publish slot from historical best hours, with evergreen (ambient) slot support.',
    inputSchema: {
      type: 'object',
      properties: {
        contentType: { type: 'string', description: 'short or long_form' },
        evergreen: { type: 'boolean', description: 'Suggest an evergreen far-ahead slot instead' }
      }
    }
  },
  {
    name: 'scan_post_publish',
    description: 'First-24h monitoring scan across recently published videos (drop-off, CTR, comment spikes; graceful with empty analytics).',
    inputSchema: {
      type: 'object',
      properties: {
        maxAgeHours: { type: 'number', description: 'Age window (default 24h)' }
      }
    }
  },
  {
    name: 'audit_scene_determinism',
    description: 'Render a scene spec twice in the sandbox and compare output hashes to prove reproducibility.',
    inputSchema: {
      type: 'object',
      properties: {
        spec: { type: 'string', description: 'Scene JSON spec' },
        engine: { type: 'string', description: 'Engine ID (default ffmpeg-kinetic)' }
      },
      required: ['spec']
    }
  }
];

const MCP_RESOURCES = [
  {
    uri: 'yaa://pipeline/overview',
    name: 'Pipeline Overview',
    description: 'Current productions, schedules, jobs, and readiness snapshot',
    mimeType: 'application/json'
  },
  {
    uri: 'yaa://recipes',
    name: 'Viral Channel Recipes',
    description: 'Built-in niche templates for Autonomous Operator and quick video creation',
    mimeType: 'application/json'
  },
  {
    uri: 'yaa://opportunities',
    name: 'Content Opportunity Radar',
    description: 'Scored viral outlier and audience-demand opportunities',
    mimeType: 'application/json'
  }
];

class YouTubeAutomationMCPServer {
  constructor(options = {}) {
    this.db = options.db || null;
    this.credentials = options.credentials || null;
    this.ingestService = options.ingestService || new SourceIngestService();
    this.ownsDb = !options.db;
    this.initialized = false;
  }

  async ensureInitialized() {
    if (this.initialized) return;
    if (!this.db) {
      this.db = new Database();
      await this.db.initialize();
    }
    if (!this.credentials) {
      this.credentials = new CredentialManager();
      await this.credentials.initialize().catch(() => {});
    }
    this.exportPack = new ExportPackService(this.db);
    this.receipts = new RunReceiptService(this.db);
    this.radar = new OpportunityRadarService(this.db, this.credentials);
    this.shorts = new ShortsRepurposingService(this.db, null);
    this.visualModes = new VisualModeService({ db: this.db });
    this.engines = new EngineRegistry({ db: this.db });
    this.costGuardrails = new CostGuardrailService({ db: this.db });
    this.brandKits = new BrandKitService({ db: this.db });
    this.voiceConsents = new VoiceConsentService({ db: this.db });
    this.aiDisclosure = new AIDisclosureService({ db: this.db });
    this.distribution = new DistributionService({ db: this.db });
    this.qualityInsights = new QualityInsightsService({ db: this.db });
    this.observability = new ObservabilityService({ db: this.db, engineRegistry: this.engines });
    this.sceneSandbox = new (require('../utils/scene-sandbox-service').SceneSandboxService)();
    this.readback = new (require('../utils/transcription-readback-service').TranscriptionReadbackService)({ costGuardrails: this.costGuardrails });
    this.trendMatcher = new (require('../utils/trend-mode-matcher').TrendModeMatcher)();
    this.music = new (require('../utils/music-sfx-service').MusicSFXService)();
    this.schedulingPolicy = new (require('../utils/scheduling-policy-service').SchedulingPolicyService)({ db: this.db });
    this.postMonitor = new (require('../utils/post-publish-monitor').PostPublishMonitor)({ db: this.db });
    this.initialized = true;
  }

  async close() {
    if (this.ownsDb && this.db?.close) {
      await this.db.close().catch(() => {});
    }
  }

  async callTool(name, args = {}) {
    await this.ensureInitialized();

    switch (name) {
      case 'get_pipeline_status': {
        const limit = Math.min(50, Math.max(1, Number(args.limit || 10)));
        const [pipeline, jobs, schedule, readiness] = await Promise.all([
          this.db.getPipelineItems(limit),
          this.db.getGenerationJobs(limit),
          this.db.getUpcomingSchedule(30),
          this.db.getLatestReadinessRun ? this.db.getLatestReadinessRun() : null
        ]);
        return {
          pipelineCount: pipeline.length,
          needsReviewCount: pipeline.filter(item => ['needs_review', 'needs_attention'].includes(item.review_status)).length,
          scheduledCount: schedule.filter(item => item.status === 'scheduled').length,
          readinessStatus: readiness?.status || 'unverified',
          pipeline,
          jobs,
          schedule
        };
      }
      case 'list_channel_recipes':
        return { recipes: listRecipes() };
      case 'ingest_source_url':
        return this.ingestService.ingestUrl(args.url);
      case 'create_content_idea': {
        const topic = String(args.topic || '').trim();
        if (!topic || topic.length > 200) throw new Error('topic must be between 1 and 200 characters');
        return this.db.createContentIdea({
          topic,
          angle: args.angle || '',
          rationale: args.rationale || 'Added via MCP server',
          style: args.style || 'explainer'
        });
      }
      case 'propose_shorts':
        return this.shorts.propose(args.productionId, {
          count: args.count || 3,
          captionStyle: args.captionStyle || 'kinetic-pop'
        });
      case 'build_export_pack':
        return this.exportPack.buildExportPack(args.productionId);
      case 'get_run_receipt':
        return this.receipts.buildReceipt(args.productionId);
      case 'list_opportunities':
        return this.radar.listOpportunities({
          status: args.status || 'all',
          limit: args.limit || 25
        });
      case 'check_retention':
        return this.db.listRetentionSnapshots({
          videoId: args.videoId || undefined,
          limit: args.limit || 10
        });
      case 'generate_strategy': {
        if (args.recipeId) {
          return applyRecipeToGeneration(args.recipeId, { topic: args.topic });
        }
        const profile = await this.db.getChannelProfile() || {};
        return {
          topic: args.topic || 'Channel strategy brief',
          targetAudience: args.targetAudience || profile.target_audience || 'General audience',
          style: profile.default_style || 'explainer',
          note: 'Review and queue in the dashboard or call create_content_idea to add to the backlog.'
        };
      }
      case 'get_content_calendar': {
        const days = Math.min(90, Math.max(1, Number(args.days || 14)));
        const [schedule, ideas] = await Promise.all([
          this.db.getUpcomingSchedule(days),
          this.db.getContentIdeas(25)
        ]);
        return { days, schedule, ideas };
      }
      case 'set_visual_mode': {
        if (!this.visualModes.isValidMode(args.mode)) {
          throw new Error(`Unknown visual mode "${args.mode}"; call list_visual_modes (GET /api/visual-modes) for the valid IDs`);
        }
        await this.db.setSetting('visual_mode', args.mode, 'Primary visual production mode');
        return { mode: args.mode, fallbackChain: this.visualModes.fallbackChain(args.mode) };
      }
      case 'list_code_engines':
        return { engines: this.engines.listEngines() };
      case 'select_code_engine':
        return this.engines.selectCodeEngine(args.sceneType || 'text_motion');
      case 'compile_scene':
        return this.engines.compileScene(args.sceneSource, args.engine || 'ffmpeg-kinetic', {});
      case 'render_scene': {
        const report = await this.engines.compileScene(args.spec, args.engine || 'ffmpeg-kinetic', {});
        if (report.rejected) {
          return { error: 'Scene rejected at compile time (determinism violations must be fixed first)', compileReport: report };
        }
        return this.engines.renderScene(report, { sceneId: args.sceneId || 'mcp_scene' });
      }
      case 'generate_code_scene': {
        const sceneType = String(args.sceneType || 'stickman_beat');
        const kindMap = { stickman_beat: 'stickman', text_motion: 'kinetic_text', process_overlay: 'process_overlay' };
        const kind = kindMap[sceneType];
        if (!kind) throw new Error(`sceneType must be one of ${Object.keys(kindMap).join(', ')}`);
        const spec = {
          kind,
          durationSeconds: Math.min(60, Math.max(1, Number(args.durationSeconds || 4))),
          width: 1280, height: 720, fps: 24,
          background: '#0b0f14', accent: '#ffd166',
          caption: args.captionText ? { text: String(args.captionText).slice(0, 120), fontSize: 56 } : undefined
        };
        const report = await this.engines.compileScene(JSON.stringify(spec), 'ffmpeg-kinetic', {});
        return { spec, compileReport: report, note: 'Render with render_scene when ready.' };
      }
      case 'render_stickman_preview': {
        const spec = {
          kind: 'stickman', durationSeconds: 2, width: 1280, height: 720, fps: 24,
          background: '#101820', accent: '#ffd166',
          character: { color: '#f4f4f6', headRadius: 34, poseA: { larm: -25, rarm: 25, lleg: -12, rleg: 12 }, poseB: { larm: 35, rarm: -35, lleg: -8, rleg: 8 } },
          caption: args.caption ? { text: String(args.caption).slice(0, 90), fontSize: 52 } : undefined
        };
        const report = await this.engines.compileScene(JSON.stringify(spec), 'ffmpeg-kinetic', {});
        return this.engines.renderScene(report, { sceneId: 'stickman_preview' });
      }
      case 'check_loop_quality':
      case 'evaluate_loop_seam':
        return this.qualityInsights.evaluateLoopSeam(args.clipPath);
      case 'get_production_cost_report':
        return this.costGuardrails.productionCostReport(args.productionId);
      case 'set_cost_budget':
        return this.costGuardrails.setBudget(args.category, Number(args.capAmount), 'monthly');
      case 'check_voice_consent':
        return this.voiceConsents.reviewConsentState(args.voiceId, {});
      case 'suggest_ai_disclosure': {
        const bundle = await this.db.getProductionBundle(args.productionId);
        if (!bundle) throw new Error(`Production not found: ${args.productionId}`);
        return this.aiDisclosure.decideForProduction({
          id: args.productionId,
          visualMode: bundle.visual_mode,
          containsSyntheticMedia: Boolean(bundle.assets?.containsSyntheticMedia)
        });
      }
      case 'transcribe_narration': {
        // Real read-back when a backend is configured; honest not_configured otherwise
        const fs = require('fs').promises;
        const stats = await fs.stat(args.audioPath).catch(() => null);
        if (!stats) {
          return { audioPath: args.audioPath, exists: false, ready: false, error: `Narration audio not found: ${args.audioPath}` };
        }
        return this.readback.readBack({ audioPath: args.audioPath, scriptText: args.scriptText || '' });
      }
      case 'draft_distribution_pack': {
        const pack = await this.exportPack.buildExportPack(args.productionId, { writeFiles: false }).catch(() => ({}));
        return this.distribution.createDraft({
          productionId: args.productionId,
          target: args.target,
          adapterId: args.adapterId,
          permission: args.permission || 'draft',
          pack
        });
      }
      case 'list_channel_brand_kits':
        return { kits: await this.brandKits.listKits() };
      case 'get_quality_report':
        return this.observability.healthReport();
      case 'run_full_pipeline': {
        const idea = await this.db.createContentIdea({
          topic: String(args.topic || '').slice(0, 200),
          angle: String(args.angle || ''),
          rationale: 'Submitted via MCP run_full_pipeline',
          style: args.style || 'explainer'
        });
        return {
          idea,
          note: 'Idea added to the backlog; generation runs through the dashboard /generate or the operator queue. Human approval still gates publishing.'
        };
      }
      case 'transcribe_narration_v2': {
        const readback = this.readback || new (require('../utils/transcription-readback-service').TranscriptionReadbackService)();
        return readback.readBack({ audioPath: args.audioPath, scriptText: args.scriptText || '' });
      }
      case 'match_trend_to_mode':
        return this.trendMatcher.match(args.trendText, args);
      case 'plan_music_mood': {
        const match = this.music.matchMood(args || {});
        return {
          ...match,
          ducking: this.music.duckingProfile(match.mood ? match.mood.id : 'curious_ambient'),
          sfxPlan: this.music.sfxPlan(args.sceneKind || 'stickman_beat')
        };
      }
      case 'suggest_publish_slot': {
        if (args.evergreen) return this.schedulingPolicy.suggestEvergreenSlot({});
        return this.schedulingPolicy.suggestNextSlot({ contentType: args.contentType || 'long_form' });
      }
      case 'scan_post_publish':
        return this.postMonitor.scanRecent({ maxAgeHours: Number(args.maxAgeHours) || 24, limit: 10 });
      case 'audit_scene_determinism':
        return this.sceneSandbox.determinismAudit(args.spec, args.engine || 'ffmpeg-kinetic', {});
      default:
        throw new Error(`Unknown MCP tool: ${name}`);
    }
  }

  async readResource(uri) {
    await this.ensureInitialized();
    if (uri === 'yaa://pipeline/overview') {
      const payload = await this.callTool('get_pipeline_status', { limit: 15 });
      return { uri, mimeType: 'application/json', text: JSON.stringify(payload, null, 2) };
    }
    if (uri === 'yaa://recipes') {
      return { uri, mimeType: 'application/json', text: JSON.stringify(listRecipes(), null, 2) };
    }
    if (uri === 'yaa://opportunities') {
      const payload = await this.radar.listOpportunities({ limit: 25 });
      return { uri, mimeType: 'application/json', text: JSON.stringify(payload, null, 2) };
    }
    throw new Error(`Unknown MCP resource URI: ${uri}`);
  }

  async handleMessage(message) {
    if (!message || typeof message !== 'object') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC request' } };
    }

    const { id, method, params = {} } = message;
    // Notifications have no id and expect no response
    if (method === 'notifications/initialized' || (id === undefined && String(method || '').startsWith('notifications/'))) {
      return null;
    }

    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false }
            },
            serverInfo: {
              name: 'youtube-automation-agent',
              version
            }
          }
        };
      }

      if (method === 'ping') {
        return { jsonrpc: '2.0', id, result: {} };
      }

      if (method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
      }

      if (method === 'tools/call') {
        const result = await this.callTool(params.name, params.arguments || {});
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            isError: false
          }
        };
      }

      if (method === 'resources/list') {
        return { jsonrpc: '2.0', id, result: { resources: MCP_RESOURCES } };
      }

      if (method === 'resources/read') {
        const resource = await this.readResource(params.uri);
        return {
          jsonrpc: '2.0',
          id,
          result: { contents: [resource] }
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` }
      };
    } catch (error) {
      if (method === 'tools/call') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ error: error.message }) }],
            isError: true
          }
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: error.message }
      };
    }
  }
}

async function startMCPServer(options = {}) {
  const server = new YouTubeAutomationMCPServer(options);
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  let buffer = Buffer.alloc(0);
  let usesContentLength = false;

  const sendResponse = payload => {
    if (!payload) return;
    const json = JSON.stringify(payload);
    if (usesContentLength) {
      const header = `Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n`;
      output.write(header + json);
    } else {
      output.write(`${json}\n`);
    }
  };

  const processBuffer = async () => {
    while (buffer.length > 0) {
      const textStart = buffer.toString('utf8', 0, Math.min(buffer.length, 64));
      if (/^Content-Length:\s*\d+/i.test(textStart)) {
        usesContentLength = true;
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const headerStr = buffer.subarray(0, headerEnd).toString('utf8');
        const match = headerStr.match(/Content-Length:\s*(\d+)/i);
        const contentLength = match ? Number(match[1]) : 0;
        const bodyStart = headerEnd + 4;
        if (buffer.length < bodyStart + contentLength) return;
        const body = buffer.subarray(bodyStart, bodyStart + contentLength).toString('utf8');
        buffer = buffer.subarray(bodyStart + contentLength);
        const msg = JSON.parse(body);
        const response = await server.handleMessage(msg);
        sendResponse(response);
      } else {
        const newlineIndex = buffer.indexOf('\n');
        if (newlineIndex === -1) return;
        const line = buffer.subarray(0, newlineIndex).toString('utf8').trim();
        buffer = buffer.subarray(newlineIndex + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        const response = await server.handleMessage(msg);
        sendResponse(response);
      }
    }
  };

  input.on('data', chunk => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')]);
    processBuffer().catch(error => {
      sendResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: error.message } });
    });
  });

  input.on('end', () => {
    server.close().catch(() => {});
  });

  return server;
}

if (require.main === module) {
  startMCPServer().catch(error => {
    process.stderr.write(`MCP server failed: ${error.message}\n`);
    process.exit(1);
  });
}

module.exports = {
  YouTubeAutomationMCPServer,
  startMCPServer,
  MCP_TOOLS,
  MCP_RESOURCES
};
