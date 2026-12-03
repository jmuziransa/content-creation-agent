'use strict';

/**
 * Trend → Recipe + Visual Mode Matcher (feature backlog v2, section 3.4)
 *
 * Given a trend/topic signal (keywords, source context, or an ingested
 * brief), recommend the recipe and visual mode whose archetype language
 * best matches. Pure local heuristics — no external call, no invented data:
 * scores are computed from keyword overlap with the shipped recipe and
 * mode metadata, and every recommendation ships with its reasoning.
 */

const { listRecipes } = require('./channel-recipes');
const { VISUAL_MODES } = require('./visual-mode-service');

// Archetype keyword dictionaries: what topics/angles each archetype usually serves
const ARCHETYPE_KEYWORDS = {
  stock_slideshow: ['history', 'documentary', 'true crime', 'unsolved', 'archive', 'cold case', 'war', 'ancient', 'empire', 'engineering', 'aviation', 'disaster', 'investigation'],
  ai_image_slideshow: ['mythology', 'philosophy', 'science', 'explainr', 'did you know', 'listicle', 'top 10', 'facts', 'space', 'psychology', 'dreams', 'paranormal'],
  hybrid: ['tech', 'ai', 'news', 'digest', 'breakdown', 'tools', 'developer', 'startup', 'review', 'roundup', 'gadget', 'software'],
  ai_video: ['storytime', 'what if', 'cinematic', 'dramatic', 'short film', 'visual story', 'hyperreal'],
  kinetic: ['quiz', 'trivia', 'facts in 60', 'listicle', 'quick facts', 'test yourself', 'challenge', 'riddle', 'puzzle'],
  screen_demo: ['github', 'repo', 'tutorial', 'walkthrough', 'setup', 'install', 'cli', 'code', 'programming', 'framework', 'api', 'dashboard'],
  stickman_code: ['psychology', 'why we', 'how the brain', 'cognitive', 'bias', 'habit', 'procrastination', 'explained simply', 'for beginners', 'history explainer'],
  stickman_hybrid: ['how it works', 'process', 'science simplified', 'ancient humans', 'evolution', 'economy'],
  satisfying_process: ['restoration', 'cleaning', 'pressure wash', 'satisfying', 'asmr', 'timelapse', 'refurbish', 'rust', 'epoxy', 'woodworking', 'detailing'],
  ambient_loop: ['sleep', 'study', 'lofi', 'rain', 'fireplace', 'ambience', 'relax', 'meditation', 'focus', 'cozy', 'calm', 'loop'],
  programmatic: ['math', 'proof', 'algorithm', 'visualization', 'animated', '3blue1brown', 'statistics', 'geometry'],
  paper_explainer: ['paper', 'research', 'study shows', 'arxiv', 'theorem', 'machine learning', 'neural', 'llm', 'attention']
};

class TrendModeMatcher {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.recipes = listRecipes();
  }

  /**
   * Match a trend signal to a recipe + visual mode recommendation.
   * @param {string} trendText trend topic / keywords / brief title
   */
  match(trendText, options = {}) {
    const text = String(trendText || '').toLowerCase();
    const tokens = text.split(/[^a-z0-9]+/).filter(t => t.length > 2);
    if (!tokens.length) {
      return {
        input: trendText,
        matched: false,
        reason: 'No usable keywords were found in the trend signal.'
      };
    }

    // Score visual modes by keyword hits (phrase hits count double)
    const modeScores = [];
    for (const [modeId, keywords] of Object.entries(ARCHETYPE_KEYWORDS)) {
      let score = 0;
      const hits = [];
      for (const keyword of keywords) {
        if (keyword.includes(' ') ? text.includes(keyword) : tokens.includes(keyword)) {
          score += keyword.includes(' ') ? 2 : 1;
          hits.push(keyword);
        }
      }
      if (score > 0) modeScores.push({ modeId, score, hits });
    }
    modeScores.sort((a, b) => b.score - a.score);
    if (!modeScores.length) {
      return {
        input: trendText,
        matched: false,
        reason: 'No archetype language matched this trend; defaulting to the hybrid mode.',
        fallback: { visualMode: 'hybrid', recipeId: null }
      };
    }

    const topMode = modeScores[0];
    const mode = VISUAL_MODES[topMode.modeId];
    const recipe = this.recipes.find(r => r.visualMode === topMode.modeId)
      || this.recipes.find(r => r.id === (options.preferredRecipe));

    const alternates = modeScores.slice(1, 3).map(entry => ({
      visualMode: entry.modeId,
      score: entry.score,
      rationale: `Also matched on: ${entry.hits.slice(0, 4).join(', ')}`
    }));

    return {
      input: trendText,
      matched: true,
      visualMode: topMode.modeId,
      modeLabel: mode ? mode.label : topMode.modeId,
      costProfile: mode ? mode.costProfile : 'unknown',
      recipeId: recipe ? recipe.id : null,
      recipeName: recipe ? recipe.name : null,
      matchedKeywords: topMode.hits,
      alternates,
      reasoning: [
        `Trend text matched ${topMode.hits.length} keyword signal(s) for the ${mode ? mode.label : topMode.modeId} archetype: ${topMode.hits.slice(0, 6).join(', ')}.`,
        `Recommended visual mode: ${topMode.modeId} (cost profile: ${mode ? mode.costProfile : 'unknown'}${mode && mode.needsGenerativeVideo ? '; generative video opt-in required' : ''}).`,
        recipe ? `Closest shipped recipe: "${recipe.name}" (${recipe.id}).` : 'No shipped recipe pins this mode; apply the mode directly.'
      ],
      suggestedAt: new Date().toISOString()
    };
  }

  listArchetypeKeywords() {
    return Object.entries(ARCHETYPE_KEYWORDS).map(([modeId, keywords]) => ({
      visualMode: modeId,
      keywords: keywords.slice()
    }));
  }
}

module.exports = { TrendModeMatcher, ARCHETYPE_KEYWORDS };
