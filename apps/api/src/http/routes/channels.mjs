import { Router } from 'express';
import { one, many, query } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import { encrypt } from '../../security/crypto.mjs';
import {
  listChannels, getChannel, createChannel, updateChannel, switchChannelMode, channelCapabilities,
  isValidPublishWindow, publishWindowsOr, validPublishWindows, PLATFORM_RULES
} from '../../domain/channels/service.mjs';
import { MODE_MANIFESTS, getMode, durationBounds } from '../../domain/modes/manifests.mjs';
import { getHarnessClass } from '../../harness/registry.mjs';
import { engineStatus } from '../../engines/availability.mjs';
import { resolveProvider, checkModeRequirements } from '../../domain/providers/registry.mjs';
import { approveProduction, rejectProduction, nextSlot } from '../../domain/publishing/planner.mjs';
import { channelAnalytics } from '../../domain/analytics/service.mjs';
import { enqueue } from '../../workers/index.mjs';
import { mediaUrl, decorateProduction } from '../../media/storage.mjs';
import { notify } from '../../domain/notifications/service.mjs';
import { audit } from '../../domain/audit/service.mjs';
import { h, requireRole } from '../middleware.mjs';
import { config } from '../../config.mjs';

// res.send() serves text/html, and the OAuth callback interpolated raw
// query params and upstream bodies into it — HTML injection on the API's
// own origin (phishing inside a trusted domain). These pages are terminal
// browser-facing notes, so they are sent as plain text.
const sendPlain = (res, status, text) => res.status(status).type('text/plain').send(text);

export function channelsRouter() {
  const router = Router();

  // ── Catalog first (no channel scope) ──────────────────────────────────
  router.get('/catalog', h(async (req, res) => {
    res.json({
      modes: MODE_MANIFESTS.map(m => ({
        id: m.id, label: m.label, description: m.description,
        formats: m.formats, aspectRatios: m.aspectRatios, duration: m.duration,
        capabilities: m.capabilities, costProfile: m.costProfile,
        harnesses: m.harnesses.map(hr => {
          const Cls = getHarnessClass(hr.id);
          return {
            id: hr.id, engine: hr.engine, paid: hr.paid, default: Boolean(hr.default),
            requirements: Cls?.requirements?.() || [],
            engineStatus: engineStatus(hr.engine)
          };
        })
      }))
    });
  }));

  router.get('/niches', h(async (req, res) => {
    res.json({ niches: await many({ text: `SELECT * FROM niches ORDER BY label` }) });
  }));

  router.get('/engines', h(async (req, res) => {
    const { listEngines } = await import('../../engines/availability.mjs');
    res.json({ engines: listEngines() });
  }));

  // ── Channel CRUD + wizard ───────────────────────────────────────────
  router.get('/', h(async (req, res) => {
    const channels = await listChannels({ includeArchived: false });
    // a channel-bound API token only ever sees its own channels (BE-02):
    // the unfiltered list leaked every tenant's channel configuration
    const bound = req.auth?.via === 'api_token' && Array.isArray(req.auth.channelIds) && req.auth.channelIds.length;
    res.json({ channels: bound ? channels.filter(c => req.auth.channelIds.includes(c.id)) : channels });
  }));

  router.post('/', requireRole('admin'), h(async (req, res) => {
    const channel = await createChannel(req.body || {}, { userId: req.user?.id, ip: req.ip });
    res.status(201).json({ channel });
  }));

  router.get('/:channelId', h(async (req, res) => {
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    res.json({ channel });
  }));

  router.patch('/:channelId', requireRole('admin'), h(async (req, res) => {
    const channel = await updateChannel(req.params.channelId, req.body || {}, { userId: req.user?.id, ip: req.ip });
    res.json({ channel });
  }));

  router.delete('/:channelId', requireRole('admin'), h(async (req, res) => {
    await query({ text: `UPDATE channels SET status='archived', updated_at=now() WHERE id=$1`, values: [req.params.channelId] });
    res.json({ ok: true });
  }));

  // ── Mode triple: view + switch (plan §5.6) ──────────────────────────
  router.get('/:channelId/mode', h(async (req, res) => {
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    const mode = getMode(channel.mode_id);
    const requirements = await checkModeRequirements({ channelId: channel.id, modeId: channel.mode_id, costMode: channel.cost_mode });
    const revisions = await many({
      text: `SELECT * FROM channel_mode_revisions WHERE channel_id=$1 ORDER BY created_at DESC LIMIT 10`,
      values: [channel.id]
    });
    res.json({
      locked: channel.mode_locked,
      current: {
        mode: { id: channel.mode_id, label: mode?.label },
        harness: { id: channel.harness_id },
        engine: { id: channel.engine_id, status: engineStatus(channel.engine_id) },
        requirements: mode?.capabilities
      },
      // the wizard collects the stickman 2D/3D variant and nothing ever
      // showed it again — surface it here so the settings panel can
      // display and change it ("chosen in the wizard and never shown
      // again" from the settings-honesty audit)
      settings: channel.settings || {},
      requirementsStatus: requirements,
      revisions
    });
  }));

  router.post('/:channelId/mode', requireRole('admin'), h(async (req, res) => {
    const channel = await switchChannelMode(req.params.channelId, req.body || {}, { userId: req.user?.id, ip: req.ip });
    res.json({ channel });
  }));

  router.get('/:channelId/capabilities', h(async (req, res) => {
    const caps = await channelCapabilities(req.params.channelId);
    if (!caps) return res.status(404).json({ error: 'channel not found' });
    res.json(caps);
  }));

  // ── Formats ──────────────────────────────────────────────────────────
  router.get('/:channelId/formats', h(async (req, res) => {
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    const rows = await many({ text: `SELECT * FROM channel_formats WHERE channel_id=$1 ORDER BY format DESC`, values: [req.params.channelId] });
    // The publish platforms chosen for a format live in their own table.
    // The read used to return only channel_formats, so the settings screen
    // had no idea which platforms a format was supposed to go to — and the
    // only place that mapping was ever set was the creation wizard.
    const targets = await many({
      text: `SELECT format, platform FROM channel_format_targets
             WHERE channel_id=$1 AND enabled=TRUE ORDER BY format, platform`,
      values: [req.params.channelId]
    });
    const byFormat = new Map();
    for (const t of targets) {
      if (!byFormat.has(t.format)) byFormat.set(t.format, []);
      byFormat.get(t.format).push(t.platform);
    }
    // Mode truth for the settings screen: which formats/aspects/durations
    // the channel's mode ACTUALLY allows, plus each platform's live status.
    // The form used to offer short+long and all aspects to every mode, so
    // kinetic (short-only) channels could "save" a long format the API
    // silently dropped, and TikTok/X/Instagram targets looked publishable
    // when their adapters are not live.
    const mode = getMode(channel.mode_id);
    res.json({
      formats: rows.map(r => ({ ...r, targets: byFormat.get(r.format) || [] })),
      mode: mode ? {
        id: mode.id,
        formats: mode.formats,
        aspectRatios: mode.aspectRatios,
        duration: mode.duration
      } : null,
      timezone: channel.timezone || 'UTC',
      platforms: Object.entries(PLATFORM_RULES).map(([id, rule]) => ({
        id,
        label: rule.label,
        live: Boolean(rule.live),
        aspect: rule.aspect || null,
        maxDuration: rule.maxDuration || null,
        note: rule.note || null
      }))
    });
  }));

  router.put('/:channelId/formats', requireRole('admin'), h(async (req, res) => {
    const { formats } = req.body || {};
    if (!Array.isArray(formats) || !formats.length) return res.status(400).json({ error: 'formats array required' });
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    const mode = getMode(channel.mode_id);
    if (!mode) return res.status(422).json({ error: 'channel has no valid mode' });
    for (const fmt of formats) {
      if (!mode.formats.includes(fmt.format)) return res.status(422).json({ error: `mode ${mode.id} does not support format ${fmt.format}` });
      // publish windows drive the publish slot; an unusable value silently
      // moved the slot days away (setUTCHours rolls over)
      if (fmt.publish_windows !== undefined) {
        if (!Array.isArray(fmt.publish_windows)) return res.status(400).json({ error: `${fmt.format} publish_windows must be an array of "HH:MM" strings` });
        for (const w of fmt.publish_windows) {
          if (!isValidPublishWindow(w)) return res.status(400).json({ error: `${fmt.format} publish window "${w}" is not a valid "HH:MM" time` });
        }
      }
      // the cadence is read by the scheduler, so a nonsense value has to be
      // refused here instead of being stored and silently ignored
      if (fmt.videos_per_week !== undefined) {
        const perWeek = Number(fmt.videos_per_week);
        if (!Number.isInteger(perWeek) || perWeek < 1 || perWeek > 21) {
          return res.status(400).json({ error: `${fmt.format} videos_per_week must be a whole number between 1 and 21` });
        }
      }
      if (fmt.max_duration_seconds !== undefined) {
        const dur = Number(fmt.max_duration_seconds);
        const bounds = durationBounds(mode.id, fmt.format);
        if (!Number.isFinite(dur) || dur < 1 || (bounds && (dur < bounds.min || dur > bounds.max))) {
          return res.status(400).json({ error: bounds
            ? `${fmt.format} max_duration_seconds must be between ${bounds.min} and ${bounds.max}`
            : `${fmt.format} max_duration_seconds must be a positive number` });
        }
      }
      if (fmt.aspect_ratio !== undefined && !mode.aspectRatios.includes(fmt.aspect_ratio)) {
        return res.status(422).json({ error: `aspect ${fmt.aspect_ratio} not supported by mode ${mode.id}` });
      }
      if (fmt.targets !== undefined) {
        if (!Array.isArray(fmt.targets)) return res.status(400).json({ error: `${fmt.format} targets must be an array of platform ids` });
        for (const platform of fmt.targets) {
          if (!PLATFORM_RULES[platform]) return res.status(422).json({ error: `unknown platform "${platform}"` });
        }
      }
    }
    for (const fmt of formats) {
      await query({
        text: `INSERT INTO channel_formats (id, channel_id, format, max_duration_seconds, aspect_ratio, caption_style, videos_per_week, publish_windows, shorts_hook, enabled)
               VALUES ($1,$2,$3,$4,$5,'auto',$6,$7,$8,$9)
               ON CONFLICT (channel_id, format) DO UPDATE SET
                 max_duration_seconds=$4, aspect_ratio=$5, videos_per_week=$6, publish_windows=$7, shorts_hook=$8, enabled=$9`,
        values: [genId('cf'), req.params.channelId, fmt.format,
          fmt.max_duration_seconds || (fmt.format === 'long' ? 900 : 60),
          fmt.aspect_ratio || (fmt.format === 'long' ? '16:9' : '9:16'),
          fmt.videos_per_week || 3,
          JSON.stringify(publishWindowsOr(fmt.publish_windows, ['09:00'])), Boolean(fmt.shorts_hook), fmt.enabled !== false]
      });
      // Replace the format's platform set when the caller sent one. The old
      // loop only ever INSERTed, so a platform removed in the UI stayed
      // enabled in the database and kept receiving published videos.
      if (Array.isArray(fmt.targets)) {
        await query({ text: `DELETE FROM channel_format_targets WHERE channel_id=$1 AND format=$2`, values: [req.params.channelId, fmt.format] });
        for (const platform of fmt.targets) {
          await query({
            text: `INSERT INTO channel_format_targets (channel_id, format, platform, enabled) VALUES ($1,$2,$3,TRUE)`,
            values: [req.params.channelId, fmt.format, platform]
          });
        }
      }
    }
    res.json({ formats: await many({ text: `SELECT * FROM channel_formats WHERE channel_id=$1 ORDER BY format DESC`, values: [req.params.channelId] }) });
  }));

  // ── Providers (channel view + bindings) ─────────────────────────────
  router.get('/:channelId/providers', h(async (req, res) => {
    const rows = await many({
      text: `SELECT pc.id, pc.scope, pc.channel_id, pc.capability, pc.provider_id, pc.label, pc.model,
                    pc.secret_hint, pc.enabled, pc.priority, ph.status AS health
             FROM provider_configs pc
             LEFT JOIN provider_health ph ON ph.provider_config_id = pc.id
             WHERE pc.scope = 'global' OR pc.channel_id = $1`,
      values: [req.params.channelId]
    });
    const bindings = await many({
      text: `SELECT b.* FROM channel_provider_bindings b WHERE b.channel_id=$1`,
      values: [req.params.channelId]
    });
    res.json({ providers: rows.map(r => ({ ...r, secret: undefined })), bindings });
  }));

  // ── Wizard test render (plan §7): 3-second proof in the chosen mode ──
  router.post('/:channelId/test-render', requireRole('editor'), h(async (req, res) => {
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    // A clips-mode channel has no generative pipeline to prove — its
    // "test" is importing a source video. Say so instead of queueing a
    // generation job its engine refuses to run.
    if (channel.mode_id === 'clips') {
      return res.status(422).json({ error: 'this channel is in Clip Studio mode — import a source video on the Clips page to see its output' });
    }
    // The proof render used to hardcode "short", so on a channel that only
    // publishes long form the job died in the worker with "format short not
    // configured for channel" — the one screen meant to prove the setup
    // works was the screen that failed.
    const enabled = (channel.formats || []).filter(f => f.enabled);
    if (!enabled.length) return res.status(422).json({ error: 'channel has no enabled format' });
    const format = enabled[0].format;
    const gjId = genId('gj');
    await query({
      // status is inlined like the /generate route: the old version had
      // four $n placeholders for three values and 500'd on every call,
      // so the wizard's 3-second proof render never actually queued
      text: `INSERT INTO generation_jobs (id, channel_id, format, topic, status, idempotency_key)
             VALUES ($1,$2,$3,'studio test render','queued',$4)`,
      values: [gjId, channel.id, format, `test-${Date.now()}`]
    });
    await enqueue('generate', {
      channel_id: channel.id,
      payload: { generationJobId: gjId }
    });
    res.status(202).json({ generationJobId: gjId, note: '3-second test render queued in the channel mode' });
  }));

  // ── Pipeline: ideas → generate → jobs → productions → review ─────────
  router.get('/:channelId/ideas', h(async (req, res) => {
    const rows = await many({
      text: `SELECT * FROM content_ideas WHERE channel_id=$1 ORDER BY created_at DESC LIMIT 50`,
      values: [req.params.channelId]
    });
    res.json({ ideas: rows });
  }));

  router.post('/:channelId/ideas', requireRole('editor'), h(async (req, res) => {
    const { title, angle = '', format = 'short', sourceUrl = null } = req.body || {};
    if (!title || String(title).trim().length < 3) return res.status(400).json({ error: 'idea title required' });
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    const enabled = (channel.formats || []).filter(f => f.enabled);
    if (!enabled.length) return res.status(422).json({ error: 'channel has no enabled format' });
    // The format is not free text. An idea for a format the channel does
    // not publish can never be queued, so it would sit in the list forever
    // and every "generate" run against it would fail on a missing format.
    if (!enabled.some(f => f.format === format)) {
      return res.status(422).json({ error: `format "${format}" is not enabled for this channel (${enabled.map(f => f.format).join(', ')})` });
    }
    const iid = genId('idea');
    await query({
      text: `INSERT INTO content_ideas (id, channel_id, title, angle, format, source, source_url)
             VALUES ($1,$2,$3,$4,$5,'manual',$6)`,
      values: [iid, req.params.channelId, String(title).slice(0, 200), String(angle).slice(0, 300), format, sourceUrl]
    });
    res.status(201).json({ id: iid });
  }));

  // Idea edits (calendar backlog + radar "add to ideas"): status moves between
  // backlog → planned → produced stay API-driven; title/angle refine in place.
  router.patch('/:channelId/ideas/:ideaId', requireRole('editor'), h(async (req, res) => {
    const idea = await one({ text: `SELECT id FROM content_ideas WHERE id=$1 AND channel_id=$2`, values: [req.params.ideaId, req.params.channelId] });
    if (!idea) return res.status(404).json({ error: 'idea not found' });
    const { title, angle, status } = req.body || {};
    const sets = [];
    const values = [];
    if (title !== undefined) {
      if (!String(title).trim() || String(title).trim().length < 3) return res.status(400).json({ error: 'idea title required' });
      sets.push('title=$' + (values.length + 1)); values.push(String(title).slice(0, 200));
    }
    if (angle !== undefined) { sets.push('angle=$' + (values.length + 1)); values.push(String(angle).slice(0, 300)); }
    if (status !== undefined) {
      if (!['new', 'planned', 'backlog', 'produced', 'dropped'].includes(status)) {
        return res.status(400).json({ error: 'status must be new, planned, backlog, produced or dropped' });
      }
      sets.push('status=$' + (values.length + 1)); values.push(status);
    }
    if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
    values.push(req.params.ideaId);
    await query({ text: `UPDATE content_ideas SET ${sets.join(', ')} WHERE id=$${values.length}`, values });
    res.json({ ok: true });
  }));

  router.delete('/:channelId/ideas/:ideaId', requireRole('editor'), h(async (req, res) => {
    const idea = await one({ text: `SELECT id FROM content_ideas WHERE id=$1 AND channel_id=$2`, values: [req.params.ideaId, req.params.channelId] });
    if (!idea) return res.status(404).json({ error: 'idea not found' });
    await query({ text: `DELETE FROM content_ideas WHERE id=$1`, values: [req.params.ideaId] });
    res.json({ ok: true });
  }));

  // generate from idea (or a free topic + optional description/brief).
  // Title only → the writer invents the description; a description is
  // treated as the brief to cover and improve on. One click runs the
  // whole pipeline: script → voice → render → QA → review gate.
  router.post('/:channelId/generate', requireRole('editor'), h(async (req, res) => {
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    if (channel.status !== 'active') return res.status(409).json({ error: `channel is ${channel.status}; activate it first` });
    // Clips mode: no generative pipeline exists on this channel — its
    // output comes from source-video imports (each cut becomes a
    // production). Queuing a generation job would land on an engine that
    // refuses to run it; refuse here with the honest pointer instead.
    if (channel.mode_id === 'clips') {
      return res.status(422).json({ error: 'this channel is in Clip Studio mode — its videos come from importing source material on the Clips page, not from generation' });
    }

    const { ideaId, topic, description = '', format = null } = req.body || {};
    let idea = null;
    if (ideaId) {
      idea = await one({ text: `SELECT * FROM content_ideas WHERE id=$1 AND channel_id=$2`, values: [ideaId, channel.id] });
      if (!idea) return res.status(404).json({ error: 'idea not found' });
    }
    // The format is the idea's own when the caller did not name one: the
    // old default of "short" meant a "long" idea generated as a short
    // whenever the caller left the format out. And a format the channel
    // does not publish is refused here instead of being accepted (202)
    // and failing later in the worker with "format X not configured".
    const enabled = (channel.formats || []).filter(f => f.enabled);
    if (!enabled.length) return res.status(422).json({ error: 'channel has no enabled format' });
    const wanted = format || idea?.format || enabled[0].format;
    if (!enabled.some(f => f.format === wanted)) {
      return res.status(422).json({ error: `format "${wanted}" is not enabled for this channel (${enabled.map(f => f.format).join(', ')})` });
    }
    const idem = `${channel.id}|${wanted}|${idea?.id || topic || 'adhoc'}|${Date.now()}`;
    const gjId = genId('gj');
    await query({
      text: `INSERT INTO generation_jobs (id, channel_id, idea_id, format, topic, brief, status, idempotency_key)
             VALUES ($1,$2,$3,$4,$5,$6,'queued',$7)`,
      values: [gjId, channel.id, idea?.id || null, wanted,
        String(topic || idea?.title || 'New video').slice(0, 200),
        String(description || idea?.angle || '').slice(0, 2000) || null, idem]
    });
    if (idea) await query({ text: `UPDATE content_ideas SET status='queued' WHERE id=$1`, values: [idea.id] });
    await enqueue('generate', { channel_id: channel.id, payload: { generationJobId: gjId } });
    res.status(202).json({ generationJobId: gjId });
  }));

  router.get('/:channelId/jobs', h(async (req, res) => {
    const rows = await many({
      text: `SELECT id, format, topic, status, stage, progress, error, production_id, created_at, completed_at
             FROM generation_jobs WHERE channel_id=$1 ORDER BY created_at DESC LIMIT 30`,
      values: [req.params.channelId]
    });
    res.json({ jobs: rows });
  }));

  router.get('/:channelId/productions', h(async (req, res) => {
    const rows = await many({
      text: `SELECT p.id, p.format, p.title, p.status, p.review_status, p.simulated, p.duration_seconds,
                    p.aspect_ratio, p.mode_id, p.quality->>'score' AS quality_score, p.cost, p.created_at,
                    p.thumbnail_path, p.video_path,
                    COALESCE((
                      SELECT json_agg(json_build_object(
                        'id', pt.id, 'platform', pt.platform, 'status', pt.status,
                        'scheduled_for', pt.scheduled_for, 'published_at', pt.published_at,
                        'external_url', pt.external_url, 'error', pt.error_message
                      ) ORDER BY pt.created_at)
                      FROM publish_targets pt WHERE pt.production_id = p.id
                    ), '[]'::json) AS targets
             FROM productions p WHERE p.channel_id=$1 ORDER BY p.created_at DESC LIMIT 50`,
      values: [req.params.channelId]
    });
    res.json({
      productions: rows.map(r => ({
        ...r,
        thumbnail_url: r.thumbnail_path ? mediaUrl(r.thumbnail_path) : null,
        video_url: r.video_path ? mediaUrl(r.video_path) : null,
        thumbnail_path: undefined, video_path: undefined
      }))
    });
  }));

  // ── Content library (QA v4): everything this channel has produced, with
  // publish targets aggregated per production and a display status the UI
  // can filter and badge on. Powers the channel "Content" tab.
  router.get('/:channelId/content', h(async (req, res) => {
    const rows = await many({
      text: `SELECT p.id, p.format, p.title, p.status, p.review_status, p.simulated,
                    p.duration_seconds, p.aspect_ratio, p.mode_id,
                    p.created_at, p.published_at, p.thumbnail_path, p.video_path,
                    COALESCE((
                      SELECT json_agg(json_build_object(
                        'platform', pt.platform, 'status', pt.status,
                        'scheduled_for', pt.scheduled_for, 'published_at', pt.published_at,
                        'external_url', pt.external_url, 'error', pt.error_message
                      ) ORDER BY pt.created_at)
                      FROM publish_targets pt WHERE pt.production_id = p.id
                    ), '[]'::json) AS targets
             FROM productions p
             WHERE p.channel_id=$1
             ORDER BY COALESCE(p.published_at, p.created_at) DESC
             LIMIT 100`,
      values: [req.params.channelId]
    });

    const items = rows.map(r => {
      const targets = r.targets || [];
      const published = targets.filter(t => t.status === 'published');
      const failed = targets.filter(t => t.status === 'failed' || t.status === 'dead');
      const scheduled = targets.filter(t => t.status !== 'published' && t.scheduled_for);
      // display status: one badge the whole UI agrees on
      let display = 'draft';
      if (published.length) display = 'published';
      else if (failed.length) display = 'failed';
      else if (scheduled.length) display = 'scheduled';
      else if (r.review_status === 'rejected') display = 'rejected';
      else if (r.status === 'needs_review' || r.status === 'needs_attention') display = 'review';
      else if (r.published_at) display = 'published';
      return {
        ...r,
        targets,
        display_status: display,
        platforms: [...new Set(targets.map(t => t.platform))],
        when: published[0]?.published_at || scheduled[0]?.scheduled_for || r.created_at,
        thumbnail_url: r.thumbnail_path ? mediaUrl(r.thumbnail_path) : null,
        video_url: r.video_path ? mediaUrl(r.video_path) : null,
        thumbnail_path: undefined, video_path: undefined
      };
    });
    res.json({
      items,
      counts: items.reduce((acc, it) => { acc[it.display_status] = (acc[it.display_status] || 0) + 1; acc.total = (acc.total || 0) + 1; return acc; }, {})
    });
  }));

  router.get('/:channelId/productions/:pid', h(async (req, res) => {
    const p = await one({ text: `SELECT * FROM productions WHERE id=$1 AND channel_id=$2`, values: [req.params.pid, req.params.channelId] });
    if (!p) return res.status(404).json({ error: 'production not found' });
    const scenes = await many({ text: `SELECT * FROM production_scenes WHERE production_id=$1 ORDER BY idx`, values: [p.id] });
    const targets = await many({ text: `SELECT id, platform, status, scheduled_for, published_at, external_url, visibility, error_message FROM publish_targets WHERE production_id=$1`, values: [p.id] });
    const reviews = await many({ text: `SELECT r.decision, r.notes, r.created_at, u.email AS reviewer FROM content_reviews r LEFT JOIN users u ON u.id=r.reviewer_id WHERE r.production_id=$1 ORDER BY r.created_at DESC`, values: [p.id] });
    res.json({ production: decorateProduction(p), scenes, targets, reviews });
  }));

  // Studio play tracking: a real engagement signal from this console (the
  // review dialog fires it once per open).
  router.post('/:channelId/productions/:pid/play', requireRole('editor'), h(async (req, res) => {
    const p = await one({ text: `SELECT id, duration_seconds FROM productions WHERE id=$1 AND channel_id=$2`, values: [req.params.pid, req.params.channelId] });
    if (!p) return res.status(404).json({ error: 'production not found' });
    const today = new Date().toISOString().slice(0, 10);
    await query({
      text: `INSERT INTO platform_metrics_daily (id, channel_id, platform, external_video_id, date, views, watch_time_seconds)
             VALUES ($1,$2,'studio',$3,$4,1,$5)
             ON CONFLICT (channel_id, platform, external_video_id, date) DO UPDATE SET
               views = platform_metrics_daily.views + 1,
               watch_time_seconds = platform_metrics_daily.watch_time_seconds + EXCLUDED.watch_time_seconds`,
      values: [genId('m'), req.params.channelId, req.params.pid, today, Math.round(Number(p.duration_seconds) || 0)]
    });
    res.json({ ok: true });
  }));

  router.post('/:channelId/productions/:pid/approve', requireRole('editor'), h(async (req, res) => {
    const result = await approveProduction(req.params.pid, {
      userId: req.user?.id, ip: req.ip,
      notes: req.body?.notes || '',
      visibility: ['public', 'unlisted', 'private'].includes(req.body?.visibility) ? req.body.visibility : 'public',
      scheduledFor: req.body?.scheduledFor || null
    });
    res.json(result);
  }));

  router.post('/:channelId/productions/:pid/reject', requireRole('editor'), h(async (req, res) => {
    const result = await rejectProduction(req.params.pid, { userId: req.user?.id, ip: req.ip, notes: req.body?.notes || '' });
    res.json(result);
  }));

  // ── Publish queue edits (the review page's "queue" tab) ──────────────
  // A queued production's target can move to another window before it
  // publishes, or be cancelled outright. Only queued targets move: a
  // published target is history, a failed one is retried by publish, not
  // edited here.
  router.patch('/:channelId/productions/:pid/targets/:targetId', requireRole('editor'), h(async (req, res) => {
    const p = await one({ text: `SELECT id, channel_id FROM productions WHERE id=$1 AND channel_id=$2`, values: [req.params.pid, req.params.channelId] });
    if (!p) return res.status(404).json({ error: 'production not found' });
    const t = await one({ text: `SELECT id, status FROM publish_targets WHERE id=$1 AND production_id=$2`, values: [req.params.targetId, p.id] });
    if (!t) return res.status(404).json({ error: 'publish target not found' });
    if (t.status !== 'queued') return res.status(409).json({ error: `target is ${t.status}, only queued targets can be edited` });
    const { scheduledFor } = req.body || {};
    if (!scheduledFor || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(scheduledFor))) {
      return res.status(400).json({ error: 'scheduledFor must be an ISO timestamp (YYYY-MM-DDTHH:MM…)' });
    }
    const when = new Date(scheduledFor);
    if (Number.isNaN(when.getTime())) return res.status(400).json({ error: 'scheduledFor is not a valid date' });
    if (when.getTime() < Date.now() - 60_000) return res.status(400).json({ error: 'cannot schedule into the past' });
    await query({
      text: `UPDATE publish_targets SET scheduled_for=$2 WHERE id=$1`,
      values: [t.id, when.toISOString()]
    });
    await audit({ userId: req.user?.id, action: 'publish.reschedule', targetType: 'production', targetId: p.id, detail: { target: t.id, scheduledFor: when.toISOString() }, ip: req.ip });
    res.json({ ok: true });
  }));

  router.delete('/:channelId/productions/:pid/targets/:targetId', requireRole('editor'), h(async (req, res) => {
    const p = await one({ text: `SELECT id, channel_id FROM productions WHERE id=$1 AND channel_id=$2`, values: [req.params.pid, req.params.channelId] });
    if (!p) return res.status(404).json({ error: 'production not found' });
    const t = await one({ text: `SELECT id, status FROM publish_targets WHERE id=$1 AND production_id=$2`, values: [req.params.targetId, p.id] });
    if (!t) return res.status(404).json({ error: 'publish target not found' });
    if (t.status === 'published') return res.status(409).json({ error: 'target already published — it cannot be cancelled' });
    await query({ text: `UPDATE publish_targets SET status='cancelled', error_message='cancelled from the review queue' WHERE id=$1`, values: [t.id] });
    // if every target of the production is now cancelled the production
    // goes back to the review gate instead of dangling in publish_queued
    const left = await one({
      text: `SELECT COUNT(*)::int AS n FROM publish_targets WHERE production_id=$1 AND status='queued'`,
      values: [p.id]
    });
    if (left.n === 0) {
      await query({ text: `UPDATE productions SET status='approved', updated_at=now() WHERE id=$1 AND status='publish_queued'`, values: [p.id] });
    }
    await audit({ userId: req.user?.id, action: 'publish.cancel', targetType: 'production', targetId: p.id, detail: { target: t.id }, ip: req.ip });
    res.json({ ok: true });
  }));

  // ── Calendar: a real month of events ─────────────────────────────────
  // Three kinds of events (user spec):
  //   publish   — publish_targets (upload goes out)
  //   creation  — queued/running generation jobs (video creation starts)
  //   planned   — content_ideas waiting in the topic queue (planning)
  router.get('/:channelId/calendar', h(async (req, res) => {
    const channel = await getChannel(req.params.channelId);
    const monthParam = String(req.query.month || '');
    let anchor = new Date();
    if (/^\d{4}-\d{2}$/.test(monthParam)) anchor = new Date(`${monthParam}-01T00:00:00Z`);
    // month=9999-99 passed the regex and made every later toISOString()
    // throw RangeError → 500. Reject invalid calendar dates with a 400.
    if (Number.isNaN(anchor.getTime())) return res.status(400).json({ error: 'month must be a real YYYY-MM' });
    const from = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
    const to = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 1, 23, 59, 59));
    const month = `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, '0')}`;

    // 1) publish targets in the window (queued + scheduled + recent publishes)
    const publishes = await many({
      text: `SELECT pt.id, pt.platform, pt.status, pt.scheduled_for, pt.external_url, p.title, p.thumbnail_path
             FROM publish_targets pt JOIN productions p ON p.id = pt.production_id
             WHERE pt.channel_id=$1 AND pt.scheduled_for >= $2 AND pt.scheduled_for <= $3
             ORDER BY pt.scheduled_for ASC NULLS LAST LIMIT 100`,
      values: [req.params.channelId, from.toISOString(), to.toISOString()]
    });

    // 2) creation starts: queued generation jobs with their planned run_at
    const creations = await many({
      text: `SELECT gj.id, gj.topic, gj.format, gj.status, j.run_at
             FROM generation_jobs gj LEFT JOIN jobs j
               ON j.type='generate' AND j.payload->>'generationJobId' = gj.id
             WHERE gj.channel_id=$1 AND gj.status IN ('queued','running')
               AND (j.run_at IS NULL OR (j.run_at >= $2 AND j.run_at <= $3))
             ORDER BY COALESCE(j.run_at, now()) ASC LIMIT 50`,
      values: [req.params.channelId, from.toISOString(), to.toISOString()]
    });

    // 3) planned: ideas waiting in the queue, spread across the month's
    //    windows by videos_per_week cadence (they are the "planning" events)
    const ideas = await many({
      text: `SELECT id, title, format, status, created_at FROM content_ideas
             WHERE channel_id=$1 AND status IN ('new','queued') ORDER BY created_at ASC LIMIT 40`,
      values: [req.params.channelId]
    });

    const windows = {};
    const perWeek = {};
    const enabledFormats = new Set();
    for (const f of channel?.formats || []) {
      windows[f.format] = f.publish_windows || [];
      perWeek[f.format] = f.videos_per_week || 0;
      if (f.enabled) enabledFormats.add(f.format);
    }

    // spread planned ideas over upcoming window slots
    //
    // Each idea is planned in ITS OWN format's windows and cadence. The
    // old projection took the first enabled format's publish_windows and
    // videos_per_week for every idea on the channel, so a long-form idea
    // on a short-form channel was shown at 09:00 with the short cadence —
    // a different slot from the one the scheduler would actually use.
    const planned = [];
    {
      const fallback = (channel?.formats || []).find(f => f.enabled) || (channel?.formats || [])[0];
      const byFormat = new Map();
      ideas.forEach(idea => {
        // an idea for a format the channel does not publish is never
        // queued by the scheduler, so showing it on the calendar is a lie
        if (idea.format && !enabledFormats.has(idea.format)) return;
        const format = idea.format && windows[idea.format] ? idea.format : (fallback && fallback.format);
        if (!format) return;
        if (!byFormat.has(format)) byFormat.set(format, []);
        byFormat.get(format).push(idea);
      });
      const base = new Date();
      for (const [format, list] of byFormat) {
        // only usable windows: a malformed one ("99:00") rolled the date
        // forward by days and put the plan in the wrong week
        const ws = validPublishWindows(windows[format] || ['10:00']);
        const perWeekCount = perWeek[format] || 3;
        const stepDays = Math.max(1, Math.round(7 / Math.max(1, perWeekCount)));
        list.forEach((idea, idx) => {
          // projected in the channel's timezone with the SAME nextSlot the
          // scheduler uses, so the calendar shows the slot the idea will
          // actually get (it used to flatly read the window as UTC).
          const slot = nextSlot({
            windows: [ws[idx % ws.length] || '10:00'],
            timezone: channel?.timezone || 'UTC',
            from: new Date(base.getTime() + idx * stepDays * 86400_000)
          });
          planned.push({ id: `plan_${idea.id}`, title: idea.title, format, status: idea.status, scheduled_for: slot.toISOString() });
        });
      }
    }

    res.json({
      month,
      events: {
        publishes: publishes.map(s => ({ ...s, type: 'publish', thumbnail_url: s.thumbnail_path ? mediaUrl(s.thumbnail_path) : null, thumbnail_path: undefined })),
        creations: creations.map(c => ({ ...c, type: 'creation' })),
        planned: planned.map(p2 => ({ ...p2, type: 'planned' }))
      },
      windows,
      videosPerWeek: perWeek
    });
  }));

  // ── Analytics (channel) ──────────────────────────────────────────────
  router.get('/:channelId/analytics', h(async (req, res) => {
    res.json(await channelAnalytics(req.params.channelId, {
      from: req.query.from || null,
      to: req.query.to || null
    }));
  }));

  // ── Engagement (plan §12.2) ─────────────────────────────────────────
  router.get('/:channelId/engagement', h(async (req, res) => {
    const comments = await many({
      text: `SELECT id, platform, external_id, author, text, likes, status, reply_draft, created_at
             FROM audience_comments WHERE channel_id=$1 ORDER BY created_at DESC LIMIT 50`,
      values: [req.params.channelId]
    });
    res.json({ comments, note: comments.length ? '' : 'No platform accounts connected yet — comments sync starts after the first publish.' });
  }));

  // save a reply draft for a comment (posts only after approval)
  router.post('/:channelId/engagement/comments/:commentId/reply', requireRole('editor'), h(async (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'reply text required' });
    const row = await one({
      text: `UPDATE audience_comments SET reply_draft=$3 WHERE id=$1 AND channel_id=$2 RETURNING id`,
      values: [req.params.commentId, req.params.channelId, text.slice(0, 1000)]
    });
    if (!row) return res.status(404).json({ error: 'comment not found' });
    res.json({ ok: true });
  }));

  // approve the reply: marked replied — the platform adapter posts it on
  // the next sync for connected accounts
  router.post('/:channelId/engagement/comments/:commentId/approve', requireRole('editor'), h(async (req, res) => {
    const row = await one({
      text: `UPDATE audience_comments SET status='replied' WHERE id=$1 AND channel_id=$2 AND reply_draft IS NOT NULL RETURNING id, reply_draft`,
      values: [req.params.commentId, req.params.channelId]
    });
    if (!row) return res.status(404).json({ error: 'comment not found (or no reply draft to approve)' });
    await notify({ channelId: req.params.channelId, type: 'engagement', level: 'success', title: 'Reply approved', message: 'The reply is queued for posting on the next platform sync.' });
    res.json({ ok: true, reply: row.reply_draft });
  }));

  // dismiss a comment (spam / ignore)
  router.post('/:channelId/engagement/comments/:commentId/reject', requireRole('editor'), h(async (req, res) => {
    const row = await one({
      text: `UPDATE audience_comments SET status='spam', reply_draft=NULL WHERE id=$1 AND channel_id=$2 RETURNING id`,
      values: [req.params.commentId, req.params.channelId]
    });
    if (!row) return res.status(404).json({ error: 'comment not found' });
    res.json({ ok: true });
  }));

  // ── Readiness (plan §12.2) ──────────────────────────────────────────
  router.get('/:channelId/readiness', h(async (req, res) => {
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    const checks = [];

    // providers — mode-aware: a capability the mode forbids is skipped
    // entirely (it can never resolve, by design), optional ones report
    // info only, required ones must resolve.
    const mode = getMode(channel.mode_id);
    for (const cap of ['text', 'tts', 'image', 'music']) {
      const level = mode?.capabilities?.[cap];
      if (level === 'forbidden') {
        checks.push({ name: `${cap} provider`, ok: true, detail: 'structurally absent in this mode' });
        continue;
      }
      const p = await resolveProvider({ channelId: channel.id, capability: cap, costMode: channel.cost_mode, modeId: channel.mode_id });
      checks.push({ name: `${cap} provider`, ok: Boolean(p), detail: p ? `${p.label} (${p.health})` : (level === 'required' ? 'not configured' : 'optional — not configured') });
    }
    // engine
    const eng = engineStatus(channel.engine_id);
    checks.push({ name: 'render engine', ok: eng.available, detail: eng.reason || eng.label });
    // formats + targets
    checks.push({ name: 'formats', ok: Boolean(channel.formats?.length), detail: channel.formats?.map(f => f.format).join(', ') || 'none' });
    const targets = channel.targets || [];
    checks.push({ name: 'publish targets', ok: Boolean(targets.length), detail: targets.map(t => t.platform).join(', ') || 'none — publishing disabled' });
    // platform accounts
    const accounts = await many({ text: `SELECT platform, status FROM platform_accounts WHERE channel_id=$1`, values: [channel.id] });
    checks.push({ name: 'platform accounts', ok: Boolean(accounts.length), detail: accounts.map(a => `${a.platform}:${a.status}`).join(', ') || 'none connected' });

    const runId = genId('rdy');
    await query({
      text: `INSERT INTO readiness_runs (id, channel_id, status, checks) VALUES ($1,$2,$3,$4)`,
      values: [runId, channel.id, checks.every(c => c.ok) ? 'pass' : 'fail', JSON.stringify(checks)]
    });
    res.json({ runId, status: checks.every(c => c.ok) ? 'pass' : 'fail', checks });
  }));

  // ── Guardrails (plan §12.2): budgets, spend, quality gates ──────────
  router.get('/:channelId/guardrails', h(async (req, res) => {
    const channelId = req.params.channelId;
    const budgets = await many({
      text: `SELECT * FROM cost_budgets WHERE channel_id=$1 ORDER BY category`,
      values: [channelId]
    });
    const spend = await many({
      text: `SELECT capability, COALESCE(SUM(amount),0)::float AS spent, COUNT(*)::int AS calls
             FROM cost_journal WHERE channel_id=$1 AND created_at > now() - interval '30 days'
             GROUP BY capability`,
      values: [channelId]
    });
    const journal = await many({
      text: `SELECT cj.capability, cj.units, cj.amount, cj.note, cj.created_at, pc.label
             FROM cost_journal cj LEFT JOIN provider_configs pc ON pc.id=cj.provider_config_id
             WHERE cj.channel_id=$1 ORDER BY cj.created_at DESC LIMIT 30`,
      values: [channelId]
    });
    const channel = await getChannel(channelId);
    res.json({
      costMode: channel?.cost_mode || 'standard',
      monthlyBudgetCap: channel?.monthly_budget_cap ?? null,
      perVideoCap: channel?.per_video_cap ?? null,
      dryRun: channel?.dry_run || false,
      gates: channel?.gates || {},
      budgets, spend, journal
    });
  }));

  // ── Platform accounts ────────────────────────────────────────────────
  router.get('/:channelId/platforms', h(async (req, res) => {
    const accounts = await many({
      text: `SELECT id, platform, external_id, display_name, status, created_at FROM platform_accounts WHERE channel_id=$1`,
      values: [req.params.channelId]
    });
    const { listAdapters } = await import('../../domain/publishing/adapters.mjs');
    res.json({ accounts, adapters: listAdapters() });
  }));

  // YouTube OAuth connect: generates the consent URL with the user's own
  // Google OAuth client (client id+secret stored encrypted per channel)
  router.post('/:channelId/platforms/youtube/connect', requireRole('admin'), h(async (req, res) => {
    const { clientId, clientSecret, redirectUri } = req.body || {};
    if (!clientId || !clientSecret) return res.status(400).json({ error: 'Google OAuth client id and secret required (create a Desktop app OAuth client in Google Cloud Console)' });
    const crypto = await import('node:crypto');
    const { encrypt } = await import('../../security/crypto.mjs');
    const state = crypto.randomBytes(16).toString('hex');
    const redirect = redirectUri || `${req.headers.origin || `http://127.0.0.1:${config.apiPort}`}/api/channels/${req.params.channelId}/platforms/youtube/callback`;
    await query({
      text: `INSERT INTO channel_settings (channel_id, key, value) VALUES ($1,$2,$3)
             ON CONFLICT (channel_id, key) DO UPDATE SET value=$3, updated_at=now()`,
      values: [req.params.channelId, 'youtube_oauth_client',
        encrypt(JSON.stringify({ clientId, clientSecret, redirect, state }))]
    });
    const url = `https://accounts.google.com/o/oauth2/v2/auth?` + new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl',
      state,
      access_type: 'offline',
      prompt: 'consent'
    });
    res.json({ url, redirect });
  }));

  // YouTube OAuth callback: exchanges the code, verifies the channel, and
  // stores encrypted tokens in platform_accounts.
  router.get('/:channelId/platforms/youtube/callback', h(async (req, res) => {
    const { code, state, error } = req.query;
    if (error) return sendPlain(res, 400, `Google returned: ${error}`);
    const stored = await one({
      text: `SELECT value FROM channel_settings WHERE channel_id=$1 AND key='youtube_oauth_client'`,
      values: [req.params.channelId]
    });
    if (!stored) return res.status(400).send('OAuth client not configured for this channel');
    const { decrypt } = await import('../../security/crypto.mjs');
    const client = decrypt(stored.value);
    if (!client || client.state !== state) return res.status(400).send('state mismatch (possible CSRF) — restart the connect flow');
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: client.clientId,
        client_secret: client.clientSecret,
        redirect_uri: client.redirect,
        grant_type: 'authorization_code'
      })
    });
    if (!tokenRes.ok) return sendPlain(res, 502, `token exchange failed: ${(await tokenRes.text()).slice(0, 300)}`);
    const tokens = await tokenRes.json();
    const { verifyToken } = await import('../../domain/publishing/adapters.mjs');
    const channelInfo = await verifyToken(tokens.access_token);
    if (!channelInfo) return sendPlain(res, 502, 'could not verify the YouTube account with the access token');
    await query({
      text: `INSERT INTO platform_accounts (id, channel_id, platform, external_id, display_name, access_token_encrypted, refresh_token_encrypted, token_expires_at, scopes, status)
             VALUES ($1,$2,'youtube',$3,$4,$5,$6, now() + ($7::bigint * interval '1 second'), $8, 'connected')
             ON CONFLICT (channel_id, platform, external_id) DO UPDATE SET
               access_token_encrypted=$5, refresh_token_encrypted=$6, token_expires_at=now() + ($7::bigint * interval '1 second'), status='connected'`,
      values: [genId('pa'), req.params.channelId, channelInfo.externalId, channelInfo.displayName,
        encrypt(tokens.access_token), tokens.refresh_token ? encrypt(tokens.refresh_token) : null,
        tokens.expires_in || 3600, tokens.scope || '']
    });
    await notify({ channelId: req.params.channelId, type: 'provider_failing', level: 'success', title: 'YouTube connected', message: `Connected ${channelInfo.displayName} — publishing is live.` });
    sendPlain(res, 200, 'YouTube account connected. You can close this tab and return to the studio.');
  }));

  // ── Per-channel feature flags (plan §20.5) ────────────────────────────
  router.get('/:channelId/flags', h(async (req, res) => {
    res.json({
      flags: await many({
        text: `SELECT flag, enabled, updated_at FROM channel_feature_flags WHERE channel_id=$1 ORDER BY flag`,
        values: [req.params.channelId]
      })
    });
  }));

  router.put('/:channelId/flags', requireRole('admin'), h(async (req, res) => {
    const { flag, enabled } = req.body || {};
    if (!flag || !/^[a-z0-9_.:-]{2,40}$/.test(String(flag))) {
      return res.status(400).json({ error: 'flag must be 2-40 chars of a-z 0-9 . _ : -' });
    }
    await query({
      text: `INSERT INTO channel_feature_flags (channel_id, flag, enabled) VALUES ($1,$2,$3)
             ON CONFLICT (channel_id, flag) DO UPDATE SET enabled=$3, updated_at=now()`,
      values: [req.params.channelId, String(flag), Boolean(enabled)]
    });
    await audit({ userId: req.user.id, channelId: req.params.channelId, action: 'channel.flag', targetType: 'channel', targetId: req.params.channelId, detail: { flag, enabled: Boolean(enabled) }, ip: req.ip });
    res.json({ ok: true, flag, enabled: Boolean(enabled) });
  }));

  router.delete('/:channelId/flags/:flag', requireRole('admin'), h(async (req, res) => {
    await query({ text: `DELETE FROM channel_feature_flags WHERE channel_id=$1 AND flag=$2`, values: [req.params.channelId, req.params.flag] });
    await audit({ userId: req.user.id, channelId: req.params.channelId, action: 'channel.flag.delete', targetType: 'channel', targetId: req.params.channelId, detail: { flag: req.params.flag }, ip: req.ip });
    res.json({ ok: true });
  }));

  // ── Channel config export/import (plan §20.7) ────────────────────────
  // Bundle everything needed to clone a working channel setup. Never
  // secrets: provider bindings carry ids/names, not encrypted keys.
  router.get('/:channelId/export', h(async (req, res) => {
    const ch = await getChannel(req.params.channelId);
    if (!ch) return res.status(404).json({ error: 'channel not found' });
    const bundle = {
      format: 'cca-channel-config',
      version: 1,
      exported_at: new Date().toISOString(),
      channel: {
        name: ch.name, mode_id: ch.mode_id, harness_id: ch.harness_id, engine_id: ch.engine_id,
        niche_id: ch.niche_id, niche_custom: ch.niche_custom, description: ch.description || '',
        language: ch.language, timezone: ch.timezone, dry_run: ch.dry_run === true
      },
      formats: await many({
        text: `SELECT format, max_duration_seconds, aspect_ratio, caption_style, videos_per_week, publish_windows, enabled
               FROM channel_formats WHERE channel_id=$1 ORDER BY format`,
        values: [ch.id]
      }),
      format_targets: await many({
        text: `SELECT format, platform, enabled FROM channel_format_targets WHERE channel_id=$1 ORDER BY format, platform`,
        values: [ch.id]
      }),
      settings: await many({ text: `SELECT key, value FROM channel_settings WHERE channel_id=$1 ORDER BY key`, values: [ch.id] }),
      feature_flags: await many({ text: `SELECT flag, enabled FROM channel_feature_flags WHERE channel_id=$1`, values: [ch.id] }),
      provider_bindings: await many({
        text: `SELECT b.capability, b.priority, b.provider_config_id, pc.provider_id, pc.label
               FROM channel_provider_bindings b JOIN provider_configs pc ON pc.id = b.provider_config_id
               WHERE b.channel_id=$1 ORDER BY b.capability, b.priority`,
        values: [ch.id]
      })
    };
    res.setHeader('content-disposition', `attachment; filename="cca-channel-${ch.slug}.json"`);
    res.json(bundle);
  }));

  // POST /api/channels/import — creates a NEW channel from an export bundle.
  // The create path runs the full wizard validation; bindings re-attach by
  // provider_config_id only when that config still exists in this database.
  router.post('/import', requireRole('admin'), h(async (req, res) => {
    const bundle = req.body || {};
    if (bundle.format !== 'cca-channel-config' || !bundle.channel) {
      return res.status(400).json({ error: 'not a cca-channel-config bundle (use the export endpoint output)' });
    }
    const suffix = String(req.body.name_suffix || ` ${new Date().toISOString().slice(0, 10)}`).slice(0, 40);
    const targetsByFormat = {};
    for (const t of bundle.format_targets || []) {
      (targetsByFormat[t.format] ||= []).push(t.platform);
    }
    const channel = await createChannel({
      name: `${bundle.channel.name}${suffix}`,
      mode_id: bundle.channel.mode_id,
      harness_id: bundle.channel.harness_id,
      engine_id: bundle.channel.engine_id,
      niche_id: bundle.channel.niche_id || null,
      niche_custom: bundle.channel.niche_custom || null,
      description: bundle.channel.description || '',
      language: bundle.channel.language || 'en',
      timezone: bundle.channel.timezone || 'UTC',
      dry_run: bundle.channel.dry_run === true,
      formats: (bundle.formats || []).map(f => ({
        format: f.format,
        max_duration_seconds: f.max_duration_seconds,
        aspect_ratio: f.aspect_ratio,
        caption_style: f.caption_style,
        videos_per_week: f.videos_per_week,
        publish_windows: f.publish_windows,
        targets: targetsByFormat[f.format] || []
      })),
      settings: Object.fromEntries((bundle.settings || []).map(s => [s.key, s.value]))
    }, { userId: req.user.id, ip: req.ip });

    for (const f of bundle.feature_flags || []) {
      await query({
        text: `INSERT INTO channel_feature_flags (channel_id, flag, enabled) VALUES ($1,$2,$3)
               ON CONFLICT (channel_id, flag) DO UPDATE SET enabled=EXCLUDED.enabled`,
        values: [channel.id, String(f.flag).slice(0, 40), Boolean(f.enabled)]
      });
    }
    const bound = [], missing = [];
    for (const b of bundle.provider_bindings || []) {
      const exists = await one({ text: `SELECT id FROM provider_configs WHERE id=$1`, values: [b.provider_config_id] });
      if (!exists) { missing.push(b.label || b.provider_config_id); continue; }
      await query({
        text: `INSERT INTO channel_provider_bindings (channel_id, capability, provider_config_id, priority)
               VALUES ($1,$2,$3,$4) ON CONFLICT (channel_id, capability, provider_config_id) DO NOTHING`,
        values: [channel.id, b.capability, b.provider_config_id, b.priority || 100]
      });
      bound.push(b.label || b.provider_config_id);
    }
    await audit({ userId: req.user.id, channelId: channel.id, action: 'channel.import', targetType: 'channel', targetId: channel.id, detail: { from: bundle.channel.name, bound, missing }, ip: req.ip });
    res.status(201).json({ id: channel.id, name: channel.name, bound_providers: bound, missing_providers: missing });
  }));

  return router;
}
