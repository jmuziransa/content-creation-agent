'use strict';

/**
 * Voice Consent Service (feature backlog v2, section 2.3 v2)
 *
 * Voice cloning compliance: consent is modeled as data (not a checkbox).
 * Every clone creates a consent record linking contract, reference
 * recording, scope flags, and active status. Downstream TTS calls read
 * the ledger; unauthorized voice IDs are rejected. Output audio supports
 * watermarking flags, and consent is revocable.
 *
 * Engines declare `supports_cloning`; cloning never mixes into the
 * generic synthesize path.
 */

const crypto = require('crypto');
const fs = require('fs').promises;

// TTS engines and whether they support voice cloning at all
const TTS_CLONING_CAPABILITY = {
  elevenlabs: { supportsCloning: true, watermarkSupport: true },
  openai: { supportsCloning: true, watermarkSupport: false },
  azure: { supportsCloning: true, watermarkSupport: true },
  gemini: { supportsCloning: false, watermarkSupport: false },
  kokoro: { supportsCloning: false, watermarkSupport: false },
  piper: { supportsCloning: false, watermarkSupport: false },
  edge_tts: { supportsCloning: false, watermarkSupport: false },
  local_openai_tts: { supportsCloning: false, watermarkSupport: false }
};

const MAX_REFERENCE_AUDIO_SECONDS = 180;

class VoiceConsentService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
  }

  listEngineCapabilities() {
    return Object.entries(TTS_CLONING_CAPABILITY).map(([engine, cap]) => ({
      engine,
      supportsCloning: cap.supportsCloning,
      watermarkSupport: cap.watermarkSupport
    }));
  }

  async listConsents(status = 'all') {
    if (!this.db) return [];
    return this.db.listVoiceConsents({ status });
  }

  async getConsent(voiceId) {
    if (!this.db) return null;
    return this.db.getVoiceConsent(voiceId);
  }

  /**
   * Create a consent ledger record. The reference recording is hashed so
   * provenance can be proven later without keeping raw copies in git.
   */
  async grantConsent({ voiceId, ownerName, contractReference, referenceRecordingPath, scopeChannels, scopeContentTypes, watermarkMethod, notes }) {
    if (!voiceId || !ownerName) throw new Error('voiceId and ownerName are required for a consent record');
    const existing = await this.db.getVoiceConsent(voiceId);
    if (existing && existing.status === 'active') {
      throw new Error(`Consent already active for voice "${voiceId}"; revoke it before re-granting`);
    }
    let referenceHash = null;
    if (referenceRecordingPath) {
      referenceHash = await this._hashFile(referenceRecordingPath);
    }
    const consent = await this.db.saveVoiceConsent({
      voiceId,
      ownerName,
      contractReference,
      referenceRecordingPath,
      referenceRecordingHash: referenceHash,
      scopeChannels: Array.isArray(scopeChannels) ? scopeChannels : [],
      scopeContentTypes: Array.isArray(scopeContentTypes) ? scopeContentTypes : [],
      watermarkRequired: true,
      watermarkMethod: watermarkMethod || 'provider_native',
      status: 'active',
      grantedAt: new Date().toISOString(),
      notes
    });
    return consent;
  }

  async revokeConsent(voiceId, reason) {
    if (!this.db) throw new Error('VoiceConsentService requires a database');
    return this.db.revokeVoiceConsent(voiceId, reason);
  }

  /**
   * Authorization gate for narration with a specific voice: downstream
   * TTS calls MUST invoke this before synthesis of a cloned voice.
   */
  async authorizeVoice(voiceId, context = {}) {
    const consent = await this.db.getVoiceConsent(voiceId);
    if (!consent) {
      throw new Error(`No consent record exists for voice "${voiceId}". Cloned voices require a consent ledger entry before synthesis.`);
    }
    if (consent.status !== 'active') {
      throw new Error(`Consent for voice "${voiceId}" is ${consent.status} (revoked at ${consent.revokedAt || 'unknown'}). Synthesis is blocked.`);
    }
    // Scope checks
    if (consent.scopeChannels.length && context.channelId && !consent.scopeChannels.includes(context.channelId)) {
      throw new Error(`Consent for voice "${voiceId}" does not cover channel "${context.channelId}" (scope: ${consent.scopeChannels.join(', ')})`);
    }
    if (consent.scopeContentTypes.length && context.contentType && !consent.scopeContentTypes.includes(context.contentType)) {
      throw new Error(`Consent for voice "${voiceId}" does not cover content type "${context.contentType}" (scope: ${consent.scopeContentTypes.join(', ')})`);
    }
    return {
      voiceId,
      consentId: consent.id,
      watermarkRequired: consent.watermarkRequired,
      watermarkMethod: consent.watermarkMethod,
      scopeChannels: consent.scopeChannels,
      scopeContentTypes: consent.scopeContentTypes,
      authorizedAt: new Date().toISOString()
    };
  }

  /**
   * Review-stage link: when a cloned voice is used, the Review console
   * shows the consent state; a revoked or scope-mismatched consent
   * blocks approval.
   */
  async reviewConsentState(voiceId, context = {}) {
    try {
      const authorization = await this.authorizeVoice(voiceId, context);
      return { voiceId, status: 'active', blocksApproval: false, authorization };
    } catch (error) {
      return { voiceId, status: 'consent_error', blocksApproval: true, reason: error.message };
    }
  }

  engineSupportsCloning(engineId) {
    const cap = TTS_CLONING_CAPABILITY[String(engineId || '').toLowerCase()];
    if (!cap) return { engine: engineId, supportsCloning: false, known: false };
    return { engine: engineId, ...cap, known: true };
  }

  validateReferenceAudio(seconds) {
    if (Number(seconds) > MAX_REFERENCE_AUDIO_SECONDS) {
      throw new Error(`Reference audio of ${seconds}s exceeds the ${MAX_REFERENCE_AUDIO_SECONDS}s maximum`);
    }
    return { ok: true, seconds: Number(seconds), max: MAX_REFERENCE_AUDIO_SECONDS };
  }

  async _hashFile(filePath) {
    const data = await fs.readFile(filePath);
    return crypto.createHash('sha256').update(data).digest('hex');
  }
}

module.exports = { VoiceConsentService, TTS_CLONING_CAPABILITY, MAX_REFERENCE_AUDIO_SECONDS };
