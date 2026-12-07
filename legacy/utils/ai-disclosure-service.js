'use strict';

/**
 * AI Disclosure Service (feature backlog v2, section 7.1 v2)
 *
 * Disclosure is decided by "photorealistic + meaningfully altered/generated"
 * (aligned with YouTube's 2026 altered-content policy), not a blunt "used AI"
 * flag. Animation, fantasy scenes, and light aesthetic edits do not require
 * the pre-upload label; photorealistic AI video/images do. The decision and
 * its reasoning are shown in Review, operators can override with a logged
 * reason, and even when the label is not required the system can suggest a
 * transparent description note.
 */

const { VISUAL_MODES } = require('./visual-mode-service');

class AIDisclosureService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
  }

  /**
   * Compute the disclosure decision for a production. Inputs: the resolved
   * visual mode and any synthetic-media evidence flags on the production.
   */
  async decideForProduction(production) {
    const visualModeId = production.visualMode || production.visual_mode || 'hybrid';
    const mode = VISUAL_MODES[visualModeId] || VISUAL_MODES.hybrid;

    const synthetic = Boolean(production.containsSyntheticMedia || production.contains_synthetic_media);
    const generativeClipsUsed = Boolean(production.assets && production.assets.providerClipsUsed);

    // Photorealistic: does the mode render content that looks real?
    const photorealistic = Boolean(mode.photorealistic) && (synthetic || generativeClipsUsed || mode.needsGenerativeVideo);
    // Meaningfully altered/generated: stock footage with Ken Burns is NOT
    // meaningfully altered; AI-generated or heavily composited content IS.
    const meaningfullyAltered = Boolean(mode.meaningfullyAltered) && (synthetic || generativeClipsUsed || mode.needsGenerativeVideo);

    const disclosureRequired = photorealistic && meaningfullyAltered;

    const reasoning = [];
    reasoning.push(`Visual mode "${visualModeId}" (${mode.label}) is ${mode.photorealistic ? '' : 'not '}photorealistic by default.`);
    if (synthetic) reasoning.push('Production carries synthetic media evidence (generated images/clips recorded on assets).');
    if (generativeClipsUsed) reasoning.push('Generative video clips were used in the final assembly.');
    reasoning.push(`Meaningfully altered/generated: ${meaningfullyAltered ? 'yes' : 'no'} — ${mode.meaningfullyAltered ? 'this mode generates/alters content' : 'this mode uses real footage or code-drawn animation'}.`);
    reasoning.push(`Decision: photorealistic AND meaningfully altered → ${disclosureRequired ? 'pre-upload disclosure label suggested' : 'no pre-upload label required by default'} (YouTube 2026 altered-content policy).`);

    const suggestedDescriptionNote = disclosureRequired
      ? 'This video includes AI-generated visuals that may look realistic.'
      : 'This video uses programmatic animation and AI-assisted scripting.';

    const decision = {
      productionId: production.id || production.productionId || 'unknown',
      visualMode: visualModeId,
      photorealistic,
      meaningfullyAltered,
      disclosureRequired,
      reasoning,
      suggestedDescriptionNote,
      decidedAt: new Date().toISOString()
    };

    if (this.db && decision.productionId !== 'unknown') {
      await this.db.saveAIDisclosureDecision(decision);
    }
    return decision;
  }

  async getDecision(productionId) {
    if (!this.db) return null;
    return this.db.getAIDisclosureDecision(productionId);
  }

  /**
   * Operator override with a mandatory logged reason.
   */
  async overrideDecision(productionId, { required, reason, overriddenBy = 'operator' }) {
    if (!this.db) throw new Error('AIDisclosureService requires a database');
    const current = await this.db.getAIDisclosureDecision(productionId);
    if (!current) throw new Error(`No disclosure decision recorded for production ${productionId}; run decideForProduction first`);
    if (!reason || !String(reason).trim()) throw new Error('An override reason is required and is logged with the decision');
    const updated = await this.db.saveAIDisclosureDecision({
      productionId,
      visualMode: current.visualMode,
      photorealistic: current.photorealistic,
      meaningfullyAltered: current.meaningfullyAltered,
      disclosureRequired: Boolean(required),
      reasoning: [
        ...current.reasoning,
        `Operator override: disclosure set to ${required ? 'required' : 'not required'} by ${overriddenBy}. Reason: ${String(reason).trim()}`
      ],
      suggestedDescriptionNote: current.suggestedDescriptionNote,
      overrideReason: String(reason).trim(),
      overriddenBy
    });
    return updated;
  }

  /**
   * Preview for the Review console: predicted requirement + suggested
   * description text, one-click write into upload metadata.
   */
  async previewForReview(production) {
    const decision = await this.decideForProduction(production);
    return {
      disclosureRequired: decision.disclosureRequired,
      photorealistic: decision.photorealistic,
      meaningfullyAltered: decision.meaningfullyAltered,
      reasoning: decision.reasoning,
      suggestedDescriptionNote: decision.suggestedDescriptionNote,
      youtubeAlteredContentSetting: decision.disclosureRequired
        ? 'altered_content_yes'
        : 'altered_content_no',
      oneClickWrite: {
        field: 'selfDeclaredMadeForKidsOrAltered',
        value: decision.disclosureRequired ? 'altered' : 'none',
        note: 'One-click write into upload metadata happens at publish time.'
      }
    };
  }
}

module.exports = { AIDisclosureService };
