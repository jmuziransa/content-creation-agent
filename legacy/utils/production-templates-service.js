'use strict';

/**
 * Production Templates & Batch Service (feature backlog v2, sections 4.4 & 4.5)
 *
 * - Channel template library: one-click "Start from this template" that sets
 *   visual mode, brand kit skeleton, default recipes, code engine, and cost
 *   mode for common successful formats.
 * - Batch production mode: "produce the next N videos in the calendar" as a
 *   single batch with human review of the whole batch (or samples).
 */

const BUILT_IN_TEMPLATES = [
  {
    id: 'tpl_classic_stock_history',
    name: 'Classic Stock History',
    archetype: 'stock_slideshow',
    description: 'Documentary-style history channel on free stock footage with Ken Burns motion.',
    visualMode: 'stock_slideshow',
    brandKitSkeleton: { styleTags: ['dark cinematic', 'archive'], palette: { primary: '#101820', accent: '#ffd166' } },
    defaultRecipes: ['faceless-history'],
    codeEngine: { enabled: false },
    costMode: '$0'
  },
  {
    id: 'tpl_stickman_explainer',
    name: 'Stickman Explainer',
    archetype: 'stickman_code',
    description: 'Procedural stickman characters with the code engine; runs 100% free after setup.',
    visualMode: 'stickman_code',
    brandKitSkeleton: { styleTags: ['stickman classic', 'playful'], characterBible: { proportions: { headRadius: 34 }, summary: 'Bean-head narrator with expressive arms' } },
    defaultRecipes: ['stickman-explainer'],
    codeEngine: { enabled: true, language: 'javascript', tools: ['ffmpeg-kinetic'] },
    costMode: '$0'
  },
  {
    id: 'tpl_satisfying_process_shorts',
    name: 'Satisfying Process Shorts',
    archetype: 'satisfying_process',
    description: 'Non-narrative process Shorts with loop detection and minimal text.',
    visualMode: 'satisfying_process',
    brandKitSkeleton: { styleTags: ['satisfying clean', 'minimal'] },
    defaultRecipes: ['satisfying-process'],
    codeEngine: { enabled: false },
    costMode: '$0'
  },
  {
    id: 'tpl_ambient_lofi',
    name: 'Ambient / Lo-fi',
    archetype: 'ambient_loop',
    description: 'Seamless looping ambient visuals; monetizes via long watch sessions.',
    visualMode: 'ambient_loop',
    brandKitSkeleton: { styleTags: ['calm', 'ambient'] },
    defaultRecipes: ['ambient-loop'],
    codeEngine: { enabled: false },
    costMode: '$0'
  },
  {
    id: 'tpl_kinetic_quiz_facts',
    name: 'Kinetic Quiz / Facts',
    archetype: 'kinetic',
    description: 'Text-first kinetic Shorts: quizzes, "facts in 60s", listicles.',
    visualMode: 'kinetic',
    brandKitSkeleton: { styleTags: ['playful quiz', 'high contrast'] },
    defaultRecipes: ['quiz-did-you-know'],
    codeEngine: { enabled: true, tools: ['ffmpeg-kinetic'] },
    costMode: '$0'
  },
  {
    id: 'tpl_paper_explainer',
    name: 'Paper-to-Explainer / Research Digest',
    archetype: 'paper_explainer',
    description: '3Blue1Brown-style math/paper explainers with Manim-style animation and local TTS.',
    visualMode: 'paper_explainer',
    brandKitSkeleton: { styleTags: ['academic', 'clean'] },
    defaultRecipes: ['paper-explainer'],
    codeEngine: { enabled: true, language: 'python', tools: ['manim', 'moviepy'] },
    costMode: '$0'
  }
];

class ProductionTemplatesService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
    this.visualModes = options.visualModes || null;
  }

  /**
   * Seed the built-in templates into the DB once.
   */
  async ensureSeeded() {
    if (!this.db) return [];
    for (const template of BUILT_IN_TEMPLATES) {
      const existing = await this.db.getChannelTemplate(template.id);
      if (!existing) await this.db.saveChannelTemplate(template);
    }
    return this.listTemplates();
  }

  async listTemplates() {
    if (!this.db) return BUILT_IN_TEMPLATES;
    const stored = await this.db.listChannelTemplates();
    return stored.length ? stored : BUILT_IN_TEMPLATES;
  }

  async getTemplate(templateId) {
    if (!this.db) return BUILT_IN_TEMPLATES.find(t => t.id === templateId) || null;
    return this.db.getChannelTemplate(templateId) || BUILT_IN_TEMPLATES.find(t => t.id === templateId) || null;
  }

  /**
   * "Start from this template": applies visual mode, brand kit skeleton,
   * recipes, code engine, and cost mode to the channel settings & profile.
   */
  async applyTemplate(templateId) {
    const template = await this.getTemplate(templateId);
    if (!template) throw new Error(`Channel template not found: ${templateId}`);

    const applied = { templateId: template.id, settingsApplied: [], brandKit: null };

    if (this.db) {
      await this.db.setSetting('visual_mode', template.visualMode, 'Primary visual production mode');
      await this.db.setSetting('cost_mode', template.costMode === '$0' ? '$0' : 'standard', 'Cost mode');
      applied.settingsApplied.push('visual_mode', 'cost_mode');

      if (template.brandKitSkeleton && Object.keys(template.brandKitSkeleton).length) {
        const kit = await this.db.saveBrandKit({
          name: `${template.name} — Brand Kit`,
          ...template.brandKitSkeleton
        });
        applied.brandKit = { id: kit.id, name: kit.name, version: kit.version };
      }
    }
    applied.template = template;
    return applied;
  }

  // ---- Batch production (backlog 4.4) ----

  /**
   * Create a batch that will produce the next N calendar items as a single
   * run; human reviews the whole batch (or a sample) instead of one-by-one.
   * The actual generation is executed by the caller (index.js) via the
   * operator's queueScheduledContent; this service tracks the batch.
   */
  async createBatch({ name, count = 3, sampleReview = false }) {
    if (!this.db) throw new Error('ProductionTemplatesService requires a database');
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      throw new Error('Batch count must be an integer between 1 and 20');
    }
    return this.db.createBatchRun({ name, requestedCount: count, sampleReview });
  }

  async attachProductions(batchId, productionIds) {
    if (!this.db) throw new Error('ProductionTemplatesService requires a database');
    if (!Array.isArray(productionIds) || !productionIds.length) throw new Error('productionIds must be a non-empty array');
    return this.db.updateBatchRun(batchId, { production_ids: productionIds, status: 'producing' });
  }

  async completeBatch(batchId, { error } = {}) {
    return this.db.updateBatchRun(batchId, {
      status: error ? 'failed' : 'completed',
      ...(error ? { error: String(error).slice(0, 500) } : {})
    });
  }

  async getBatch(batchId) {
    if (!this.db) return null;
    return this.db.getBatchRun(batchId);
  }

  async listBatches(limit = 10) {
    if (!this.db) return [];
    return this.db.listBatchRuns({ limit });
  }
}

module.exports = { ProductionTemplatesService, BUILT_IN_TEMPLATES };
