'use strict';

/**
 * Visual Mode Service (feature backlog v2, section 0)
 *
 * Single source of truth for the full faceless-channel visual mode spectrum,
 * per-mode capability flags (generative video need, cost profile, disclosure
 * hints), validation, and the free fallback chain that guarantees every
 * production can still produce a real MP4 even when paid providers fail.
 */

const VISUAL_MODES = {
  stock_slideshow: {
    id: 'stock_slideshow',
    label: 'Stock + Motion',
    archetype: 'Stock + Motion',
    description: 'Pexels/Pixabay/Wikimedia stills with Ken Burns motion and transitions.',
    needsGenerativeVideo: false,
    costProfile: 'free',
    imageProvider: ['pexels', 'pixabay', 'local'],
    motionEngine: ['kenburns', 'ffmpeg-kinetic'],
    photorealistic: true,
    meaningfullyAltered: false,
    loopable: false,
    narrativeWeight: 'full'
  },
  ai_image_slideshow: {
    id: 'ai_image_slideshow',
    label: 'AI Image Slideshow',
    archetype: 'AI Image Slideshow',
    description: 'Generated stills per scene with Ken Burns motion and style locking.',
    needsGenerativeVideo: false,
    costProfile: 'low-medium',
    imageProvider: ['gemini', 'openai', 'local'],
    motionEngine: ['kenburns', 'ffmpeg-kinetic', 'remotion'],
    photorealistic: true,
    meaningfullyAltered: true,
    loopable: false,
    narrativeWeight: 'full'
  },
  hybrid: {
    id: 'hybrid',
    label: 'Hybrid Stock + AI',
    archetype: 'Hybrid Stock + AI',
    description: 'Stock B-roll primary with AI-generated hero scenes.',
    needsGenerativeVideo: false,
    costProfile: 'low',
    imageProvider: ['pexels', 'pixabay', 'gemini', 'openai', 'local'],
    motionEngine: ['kenburns', 'ffmpeg-kinetic', 'remotion'],
    photorealistic: true,
    meaningfullyAltered: false,
    loopable: false,
    narrativeWeight: 'full'
  },
  ai_video: {
    id: 'ai_video',
    label: 'AI Video Clips',
    archetype: 'AI Video Clips',
    description: 'Short generative clips (Seedance, Kling, Wan, Gemini Omni, MiniMax) with slideshow fallback. Opt-in only with hard spend caps.',
    needsGenerativeVideo: true,
    costProfile: 'medium-high',
    imageProvider: ['gemini', 'openai'],
    motionEngine: ['ffmpeg-kinetic', 'remotion'],
    photorealistic: true,
    meaningfullyAltered: true,
    loopable: false,
    narrativeWeight: 'full'
  },
  kinetic: {
    id: 'kinetic',
    label: 'Motion Graphics / Kinetic',
    archetype: 'Motion Graphics / Kinetic',
    description: 'Text animations, lower-thirds, progress bars, code-driven motion.',
    needsGenerativeVideo: false,
    costProfile: 'low',
    imageProvider: ['none'],
    motionEngine: ['ffmpeg-kinetic', 'remotion', 'hyperframes', 'svg_gsap'],
    photorealistic: false,
    meaningfullyAltered: false,
    loopable: false,
    narrativeWeight: 'full'
  },
  screen_demo: {
    id: 'screen_demo',
    label: 'Screen / Software Demo',
    archetype: 'Screen / Software Demo',
    description: 'Playwright screen capture or user-provided clips with overlays and zoom.',
    needsGenerativeVideo: false,
    costProfile: 'free-low',
    imageProvider: ['local'],
    motionEngine: ['kenburns', 'ffmpeg-kinetic'],
    photorealistic: false,
    meaningfullyAltered: false,
    loopable: false,
    narrativeWeight: 'full'
  },
  stickman_code: {
    id: 'stickman_code',
    label: 'Stickman / 2D Animated Explainer (Code)',
    archetype: 'Stickman / 2D / 2.5D Animated Explainer',
    description: 'Procedural forward-kinematics stick figures drawn by code; can run 100% free.',
    needsGenerativeVideo: false,
    costProfile: 'free',
    imageProvider: ['none'],
    motionEngine: ['ffmpeg-kinetic', 'remotion', 'moviepy', 'svg_gsap'],
    photorealistic: false,
    meaningfullyAltered: false,
    loopable: false,
    narrativeWeight: 'full'
  },
  stickman_hybrid: {
    id: 'stickman_hybrid',
    label: 'Stickman + AI/Blender Backgrounds',
    archetype: 'Stickman / 2D / 2.5D Animated Explainer',
    description: 'Code characters composited into AI or simple 3D backgrounds.',
    needsGenerativeVideo: false,
    costProfile: 'low',
    imageProvider: ['gemini', 'openai', 'local'],
    motionEngine: ['ffmpeg-kinetic', 'remotion', 'moviepy', 'svg_gsap', 'blender'],
    photorealistic: false,
    meaningfullyAltered: false,
    loopable: false,
    narrativeWeight: 'full'
  },
  satisfying_process: {
    id: 'satisfying_process',
    label: 'Satisfying / Process / Timelapse',
    archetype: 'Satisfying / Oddly Satisfying / Process / Timelapse',
    description: 'Long continuous or looped process footage with minimal text overlays.',
    needsGenerativeVideo: false,
    costProfile: 'free-medium',
    imageProvider: ['pexels', 'pixabay', 'local'],
    motionEngine: ['kenburns', 'ffmpeg-kinetic'],
    photorealistic: true,
    meaningfullyAltered: false,
    loopable: true,
    narrativeWeight: 'none'
  },
  ambient_loop: {
    id: 'ambient_loop',
    label: 'Ambient / Lo-fi / Sleep / Study',
    archetype: 'Ambient / Lo-fi / Sleep / Study',
    description: 'Seamless loops, static or very slow camera; monetizes via long watch sessions.',
    needsGenerativeVideo: false,
    costProfile: 'free',
    imageProvider: ['pexels', 'pixabay', 'local'],
    motionEngine: ['kenburns', 'ffmpeg-kinetic'],
    photorealistic: true,
    meaningfullyAltered: false,
    loopable: true,
    narrativeWeight: 'none'
  },
  programmatic: {
    id: 'programmatic',
    label: 'Programmatic / Code-First Scenes',
    archetype: 'Programmatic / Code-First Scenes',
    description: 'Scenes written as actual code (Python/TS/JS) and rendered deterministically.',
    needsGenerativeVideo: false,
    costProfile: 'free',
    imageProvider: ['none'],
    motionEngine: ['remotion', 'hyperframes', 'manim', 'moviepy', 'blender', 'motion_canvas', 'revideo'],
    photorealistic: false,
    meaningfullyAltered: false,
    loopable: false,
    narrativeWeight: 'full'
  },
  paper_explainer: {
    id: 'paper_explainer',
    label: 'Paper-to-Explainer / Research Digest',
    archetype: 'Paper-to-Explainer / Research Digest',
    description: '3Blue1Brown-style math animation with local TTS; $0 local pipeline.',
    needsGenerativeVideo: false,
    costProfile: 'free',
    imageProvider: ['none'],
    motionEngine: ['manim', 'motion_canvas', 'revideo', 'remotion'],
    photorealistic: false,
    meaningfullyAltered: false,
    loopable: false,
    narrativeWeight: 'full'
  }
};

const FREE_FALLBACK_CHAIN = {
  default: ['stock_slideshow'],
  ai_video: ['hybrid', 'stock_slideshow'],
  ai_image_slideshow: ['hybrid', 'stock_slideshow'],
  hybrid: ['stock_slideshow'],
  stickman_hybrid: ['stickman_code', 'stock_slideshow'],
  satisfying_process: ['ambient_loop', 'stock_slideshow'],
  ambient_loop: ['stock_slideshow'],
  programmatic: ['stickman_code', 'stock_slideshow'],
  paper_explainer: ['programmatic', 'stickman_code', 'stock_slideshow'],
  kinetic: ['stickman_code', 'stock_slideshow'],
  screen_demo: ['stock_slideshow'],
  stickman_code: ['stock_slideshow']
};

class VisualModeService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
  }

  listModes() {
    return Object.values(VISUAL_MODES).map(mode => ({
      id: mode.id,
      label: mode.label,
      archetype: mode.archetype,
      description: mode.description,
      needsGenerativeVideo: mode.needsGenerativeVideo,
      costProfile: mode.costProfile,
      motionEngines: mode.motionEngine,
      imageProviders: mode.imageProvider,
      photorealistic: mode.photorealistic,
      loopable: mode.loopable,
      narrativeWeight: mode.narrativeWeight
    }));
  }

  getMode(modeId) {
    const mode = VISUAL_MODES[modeId];
    if (!mode) return null;
    return { ...mode };
  }

  isValidMode(modeId) {
    return Boolean(VISUAL_MODES[modeId]);
  }

  fallbackChain(modeId) {
    return [modeId, ...(FREE_FALLBACK_CHAIN[modeId] || FREE_FALLBACK_CHAIN.default)];
  }

  /**
   * Resolve the effective visual mode config for a production, honoring
   * channel settings, generative-video opt-in gates, and $0 mode.
   */
  async resolveForProduction(production, options = {}) {
    const settings = await this._loadSettings();
    const requestedMode = production.visualMode || production.visual_mode || settings.visualMode || 'hybrid';
    const costMode = options.costMode || production.costMode || settings.costMode || 'standard';
    const zeroBudget = costMode === '$0';

    const resolved = {
      primary: this.isValidMode(requestedMode) ? requestedMode : 'hybrid',
      fallback: settings.visualModeFallback || 'stock_slideshow',
      chain: [],
      generativeVideo: {
        enabled: false,
        maxPaidSecondsPerVideo: Number(settings.generativeVideoMaxPaidSeconds || 15),
        providers: ['seedance', 'kling', 'wan', 'gemini-omni', 'minimax'],
        preferLocalFirst: true
      },
      imageProvider: 'auto',
      motionEngine: 'kenburns',
      reasoning: []
    };

    resolved.chain = this.fallbackChain(resolved.primary);

    // Generative video is never the default; requires explicit opt-in.
    const generativeEnabled = settings.generativeVideoEnabled === 'true' || settings.generativeVideoEnabled === true;
    if (resolved.primary === 'ai_video' && !generativeEnabled) {
      resolved.primary = 'hybrid';
      resolved.reasoning.push('ai_video requires explicit generative_video_enabled opt-in; downgraded to hybrid');
    }

    // $0 mode: generative video is hard-disabled; AI images may fall to stock.
    if (zeroBudget && resolved.primary === 'ai_video') {
      resolved.primary = 'hybrid';
      resolved.reasoning.push('$0 mode downgraded ai_video to hybrid');
    }
    if (zeroBudget) {
      resolved.generativeVideo.enabled = false;
      resolved.generativeVideo.maxPaidSecondsPerVideo = 0;
      resolved.reasoning.push('$0 mode disables paid generative video');
    }
    if (zeroBudget && ['ai_image_slideshow'].includes(resolved.primary)) {
      resolved.primary = 'hybrid';
      resolved.reasoning.push('$0 mode downgraded ai_image_slideshow to hybrid (stock primary)');
    }

    const mode = VISUAL_MODES[resolved.primary];
    resolved.motionEngine = mode.motionEngine[0];
    resolved.imageProvider = mode.imageProvider[0] === 'none' ? 'none' : 'auto';
    resolved.needsGenerativeVideo = mode.needsGenerativeVideo;
    resolved.costProfile = mode.costProfile;
    resolved.photorealistic = mode.photorealistic;
    resolved.loopable = mode.loopable;
    resolved.narrativeWeight = mode.narrativeWeight;

    if (resolved.generativeVideo.enabled && mode.needsGenerativeVideo) {
      resolved.generativeVideo.enabled = true;
    }

    return resolved;
  }

  async _loadSettings() {
    const defaults = {
      visualMode: 'hybrid',
      visualModeFallback: 'stock_slideshow',
      generativeVideoEnabled: 'false',
      generativeVideoMaxPaidSeconds: 15,
      costMode: 'standard'
    };
    if (!this.db) return defaults;
    const out = { ...defaults };
    for (const key of Object.keys(defaults)) {
      const value = await this.db.getSetting(key);
      if (value !== null && value !== undefined) out[key] = value;
    }
    return out;
  }

  /**
   * Describe a mode for the Review console: which backend will be used,
   * estimated cost class, loopability, and narrative weight.
   */
  describeForReview(modeId) {
    const mode = VISUAL_MODES[modeId];
    if (!mode) return null;
    return {
      mode: mode.id,
      label: mode.label,
      backend: mode.motionEngine[0],
      estimatedCostClass: mode.costProfile,
      loopable: mode.loopable,
      narrativeWeight: mode.narrativeWeight,
      photorealistic: mode.photorealistic,
      disclosureHint: mode.photorealistic && mode.meaningfullyAltered
        ? 'photorealistic + meaningfully altered → disclosure suggested'
        : 'no pre-upload disclosure label required by default'
    };
  }
}

module.exports = { VisualModeService, VISUAL_MODES, FREE_FALLBACK_CHAIN };
