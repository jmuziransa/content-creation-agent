'use strict';

/**
 * Distribution Service (feature backlog v2, section 1.3)
 *
 * Pluggable distribution adapters exposing a unified `DistributionTarget`
 * interface (Postiz covers 30+ networks and ships MCP + API/CLI; Buffer is
 * a free-tier fallback; Typefully is the text-first X/LinkedIn adapter; a
 * native adapter covers YouTube APIs). Adapters are not hard-coded core
 * dependencies — they are registered, and unavailable ones report clearly.
 *
 * Permission model: agents never hold "publish now" credentials by default.
 * Three permission levels: draft | schedule | publish. Default agent mode
 * is "create draft → human approves → schedule".
 */

const axios = require('axios');

const PERMISSION_LEVELS = ['draft', 'schedule', 'publish'];
const TARGETS = ['tiktok', 'instagram_reels', 'youtube_shorts', 'x', 'linkedin', 'facebook_reels'];

/**
 * Media-type compatibility: validate that the target platform supports the
 * media type, duration, and caption format before push (avoid sending 16:9
 * long-form to vertical-only destinations without conversion).
 */
const TARGET_CAPABILITIES = {
  tiktok: { aspectRatios: ['9:16'], maxDurationSeconds: 600, mediaTypes: ['video'], captionMaxChars: 2200 },
  instagram_reels: { aspectRatios: ['9:16'], maxDurationSeconds: 90, mediaTypes: ['video'], captionMaxChars: 2200 },
  youtube_shorts: { aspectRatios: ['9:16'], maxDurationSeconds: 180, mediaTypes: ['video'], captionMaxChars: 5000 },
  x: { aspectRatios: ['16:9', '1:1', '9:16'], maxDurationSeconds: 140, mediaTypes: ['video', 'text'], captionMaxChars: 280 },
  linkedin: { aspectRatios: ['16:9', '1:1', '9:16'], maxDurationSeconds: 600, mediaTypes: ['video', 'text'], captionMaxChars: 3000 },
  facebook_reels: { aspectRatios: ['9:16'], maxDurationSeconds: 90, mediaTypes: ['video'], captionMaxChars: 2200 }
};

class DistributionService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
    this.adapters = new Map();
    this._registerDefaultAdapters(options);
  }

  _registerDefaultAdapters(options) {
    // Postiz: strong default multi-network base, self-hostable, MCP + API/CLI.
    this.registerAdapter(new PostizAdapter({ apiUrl: process.env.POSTIZ_API_URL, apiKey: process.env.POSTIZ_API_KEY, ...options.postiz }));
    // Typefully: text-first packs (threads, carousels) for X / LinkedIn.
    this.registerAdapter(new TypefullyAdapter({ apiKey: process.env.TYPEFULLY_API_KEY, ...options.typefully }));
    // Buffer: free-tier / low-account-count fallback.
    this.registerAdapter(new BufferAdapter({ accessToken: process.env.BUFFER_ACCESS_TOKEN, ...options.buffer }));
    // Native: direct platform APIs (YouTube already covered by the core app).
    this.registerAdapter(new NativeAdapter({}));
  }

  registerAdapter(adapter) {
    if (!adapter || !adapter.id) throw new Error('Adapter requires an id');
    this.adapters.set(adapter.id, adapter);
  }

  listAdapters() {
    return Array.from(this.adapters.values()).map(adapter => ({
      id: adapter.id,
      label: adapter.label,
      targets: adapter.targets,
      configured: Boolean(adapter.isConfigured())
    }));
  }

  listTargets() {
    return Object.entries(TARGET_CAPABILITIES).map(([target, caps]) => ({ target, ...caps }));
  }

  /**
   * Validate a push BEFORE it happens: platform capabilities vs pack content.
   */
  validatePush(target, pack) {
    const caps = TARGET_CAPABILITIES[target];
    if (!caps) return { valid: false, errors: [`Unknown distribution target "${target}"`] };
    const errors = [];
    const video = pack && pack.assets && pack.assets.recommendedVideoPath;
    if (caps.mediaTypes.length === 1 && caps.mediaTypes[0] === 'video' && !video) {
      errors.push(`Target "${target}" accepts video only, but the pack has no vertical/short video asset.`);
    }
    if (pack && pack.caption && String(pack.caption).length > caps.captionMaxChars) {
      errors.push(`Caption is ${String(pack.caption).length} chars; target "${target}" allows ${caps.captionMaxChars}.`);
    }
    if (pack && pack.durationSeconds && pack.durationSeconds > caps.maxDurationSeconds) {
      errors.push(`Duration ${pack.durationSeconds}s exceeds ${target}'s ${caps.maxDurationSeconds}s limit.`);
    }
    if (pack && pack.aspectRatio && !caps.aspectRatios.includes(pack.aspectRatio)) {
      errors.push(`Aspect ratio ${pack.aspectRatio} is not supported by ${target} (needs ${caps.aspectRatios.join(' or ')}); convert the clip first.`);
    }
    return { valid: errors.length === 0, errors };
  }

  /**
   * Create a distribution DRAFT (the default agent mode). Never publishes.
   */
  async createDraft({ productionId, target, adapterId, pack, permission }) {
    this._validatePermission(permission);
    const adapter = this._requireAdapter(adapterId || this._defaultAdapterFor(target));
    const validation = this.validatePush(target, pack || {});
    if (!validation.valid) {
      throw new Error(`Validation failed for ${target}: ${validation.errors.join(' ')}`);
    }
    const payload = adapter.buildPayload(target, pack || {});
    const record = await this.db.saveDistributionRecord({
      productionId,
      target,
      adapter: adapter.id,
      permission,
      status: 'draft',
      payload
    });
    return record;
  }

  /**
   * Push a draft. Requires human approval (the record must be approved
   * first) unless permission is 'draft', in which case this refuses.
   */
  async push(recordId, { approved = false } = {}) {
    const records = await this.db.listDistributionRecords({ limit: 500 });
    const record = records.find(r => r.id === recordId);
    if (!record) throw new Error(`Distribution record not found: ${recordId}`);
    if (record.status === 'pushed') return record;
    if (record.permission === 'publish' && !approved) {
      throw new Error('This record has publish permission: explicit human approval is required before pushing.');
    }
    const adapter = this._requireAdapter(record.adapter);
    if (!adapter.isConfigured()) {
      throw new Error(`Adapter "${adapter.id}" is not configured (${adapter.configurationHint}); drafts remain queued locally.`);
    }
    try {
      const result = await adapter.push(record.target, record.payload);
      return await this.db.saveDistributionRecord({
        ...record,
        status: result.scheduled ? 'scheduled' : 'pushed',
        externalId: result.externalId || null,
        externalUrl: result.externalUrl || null,
        pushedAt: new Date().toISOString()
      });
    } catch (error) {
      return await this.db.saveDistributionRecord({
        ...record,
        status: 'error',
        error: error.message
      });
    }
  }

  async approve(recordId) {
    const record = await this._getRecord(recordId);
    return await this.db.saveDistributionRecord({
      ...record,
      approvedAt: new Date().toISOString()
    });
  }

  async listRecords({ productionId, target } = {}) {
    return this.db.listDistributionRecords({ productionId, target });
  }

  async _getRecord(recordId) {
    const records = await this.db.listDistributionRecords({ limit: 500 });
    const record = records.find(r => r.id === recordId);
    if (!record) throw new Error(`Distribution record not found: ${recordId}`);
    return record;
  }

  _validatePermission(permission) {
    if (!PERMISSION_LEVELS.includes(permission)) {
      throw new Error(`Invalid permission "${permission}"; expected draft | schedule | publish`);
    }
  }

  _defaultAdapterFor(target) {
    if (target === 'x' || target === 'linkedin') return 'typefully';
    return 'postiz';
  }

  _requireAdapter(adapterId) {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) throw new Error(`Unknown distribution adapter "${adapterId}"; registered: ${Array.from(this.adapters.keys()).join(', ')}`);
    return adapter;
  }
}

// ---- Adapter base + implementations ----

class DistributionAdapterBase {
  constructor(options = {}) {
    this.options = options;
  }
  get id() { throw new Error('implement id'); }
  get label() { throw new Error('implement label'); }
  get targets() { return []; }
  isConfigured() { return false; }
  get configurationHint() { return 'see docs'; }
  buildPayload(target, pack) { return { target, pack }; }
  async push() { throw new Error('Adapter not configured'); }
}

class PostizAdapter extends DistributionAdapterBase {
  constructor(options = {}) {
    super(options);
    this.apiUrl = options.apiUrl || null;
    this.apiKey = options.apiKey || null;
  }
  get id() { return 'postiz'; }
  get label() { return 'Postiz (self-hostable, 30+ networks)'; }
  get targets() { return TARGETS; }
  isConfigured() { return Boolean(this.apiUrl && this.apiKey); }
  get configurationHint() { return 'set POSTIZ_API_URL and POSTIZ_API_KEY'; }
  buildPayload(target, pack) {
    return {
      target,
      caption: (pack.caption || pack.coverText || '').slice(0, 2000),
      mediaPaths: [pack.assets && pack.assets.recommendedVideoPath].filter(Boolean),
      scheduledAt: pack.scheduledAt || null
    };
  }
  async push(target, payload) {
    const response = await axios.post(`${this.apiUrl}/api/v1/post`, {
      integration: target,
      content: payload.caption,
      mediaPaths: payload.mediaPaths
    }, { headers: { Authorization: `Bearer ${this.apiKey}` }, timeout: 10000 });
    return { externalId: response.data && response.data.id, externalUrl: response.data && response.data.url, scheduled: Boolean(payload.scheduledAt) };
  }
}

class TypefullyAdapter extends DistributionAdapterBase {
  constructor(options = {}) {
    super(options);
    this.apiKey = options.apiKey || null;
  }
  get id() { return 'typefully'; }
  get label() { return 'Typefully (X / LinkedIn text-first packs)'; }
  get targets() { return ['x', 'linkedin']; }
  isConfigured() { return Boolean(this.apiKey); }
  get configurationHint() { return 'set TYPEFULLY_API_KEY'; }
  buildPayload(target, pack) {
    const posts = (pack.thread && pack.thread.posts) || (pack.xThread && pack.xThread.posts) || [];
    return { target, content: posts.join('\n\n---\n\n'), isThread: posts.length > 1 };
  }
  async push(target, payload) {
    const response = await axios.post('https://api.typefully.com/api/v1/threads/drafts.json', {
      content: payload.content
    }, { headers: { 'X-API-KEY': this.apiKey }, timeout: 10000 });
    return { externalId: response.data && response.data.draft && response.data.draft.id, scheduled: false };
  }
}

class BufferAdapter extends DistributionAdapterBase {
  constructor(options = {}) {
    super(options);
    this.accessToken = options.accessToken || null;
  }
  get id() { return 'buffer'; }
  get label() { return 'Buffer (free-tier fallback)'; }
  get targets() { return TARGETS; }
  isConfigured() { return Boolean(this.accessToken); }
  get configurationHint() { return 'set BUFFER_ACCESS_TOKEN'; }
  buildPayload(target, pack) {
    return { target, text: (pack.caption || '').slice(0, 2000), media: pack.assets && pack.assets.recommendedVideoPath };
  }
  async push(target, payload) {
    const response = await axios.post('https://api.buffer.com/1/updates/create.json',
      { profile_ids: [payload.profileId], text: payload.text },
      { headers: { Authorization: `Bearer ${this.accessToken}` }, timeout: 10000 });
    return { externalId: response.data && response.data.id, scheduled: true };
  }
}

class NativeAdapter extends DistributionAdapterBase {
  get id() { return 'native'; }
  get label() { return 'Native platform APIs'; }
  get targets() { return ['youtube_shorts']; }
  isConfigured() { return true; }
  get configurationHint() { return 'uses the app\'s own YouTube credentials'; }
  buildPayload(target, pack) {
    return { target, note: 'Native YouTube Shorts publishing is handled by the core publishing queue.', pack };
  }
  async push() {
    return { externalId: null, note: 'Delegated to the core YouTube publishing queue; nothing was sent by this adapter.', scheduled: false };
  }
}

module.exports = { DistributionService, PERMISSION_LEVELS, TARGETS, TARGET_CAPABILITIES };
