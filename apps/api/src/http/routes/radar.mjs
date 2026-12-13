import { Router } from 'express';
import { one, many, query } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import { h, requireRole } from '../middleware.mjs';
import { audit } from '../../domain/audit/service.mjs';
import { getChannel } from '../../domain/channels/service.mjs';

// Outlier radar (migration 015): competitor videos running far above their
// channel's own median — the radar page's records, persisted per channel.
// A snapshot is either posted by an operator-side scanner integration or
// curated by hand; both store the frontend's outlier shape verbatim in
// `items`, so the page renders whatever the scan found.

const MAX_ITEMS = 200;

function validateItem(it, idx) {
  if (!it || typeof it !== 'object') return `item ${idx} must be an object`;
  if (typeof it.title !== 'string' || !it.title.trim()) return `item ${idx}: title required`;
  if (typeof it.channel !== 'string' || !it.channel.trim()) return `item ${idx}: channel required`;
  const views = Number(it.views);
  const median = Number(it.medianViews);
  const multiple = Number(it.multiple);
  if (!Number.isFinite(views) || views < 0) return `item ${idx}: views must be a number`;
  if (!Number.isFinite(median) || median <= 0) return `item ${idx}: medianViews must be a positive number`;
  if (!Number.isFinite(multiple) || multiple <= 0) return `item ${idx}: multiple must be a positive number`;
  return null;
}

export function radarRouter() {
  const router = Router();

  // latest snapshot per channel across the workspace (the radar page scopes
  // by channel client-side; every snapshot's items carry channelId too)
  router.get('/', h(async (req, res) => {
    const rows = await many({
      text: `SELECT DISTINCT ON (channel_id) id, channel_id, scope, items, created_at
             FROM radar_snapshots ORDER BY channel_id, created_at DESC`
    });
    const outliers = rows.flatMap(s =>
      (s.items || []).map((it, i) => ({
        id: `${s.id}_${i}`,
        channelId: s.channel_id,
        ...it
      }))
    );
    res.json({ outliers, snapshots: rows.length });
  }));

  router.get('/:channelId', h(async (req, res) => {
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    const snap = await one({
      text: `SELECT id, items, created_at FROM radar_snapshots WHERE channel_id=$1
             ORDER BY created_at DESC LIMIT 1`,
      values: [req.params.channelId]
    });
    const outliers = (snap?.items || []).map((it, i) => ({ id: `${snap.id}_${i}`, channelId: req.params.channelId, ...it }));
    res.json({ outliers, createdAt: snap?.created_at || null });
  }));

  // post a scan result for one channel (editor+; a scanner integration or
  // a manual curation). Replaces the channel's previous snapshot.
  router.post('/:channelId', requireRole('editor'), h(async (req, res) => {
    const channel = await getChannel(req.params.channelId);
    if (!channel) return res.status(404).json({ error: 'channel not found' });
    const { items, scope = 'competitors' } = req.body || {};
    if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'items array required' });
    if (items.length > MAX_ITEMS) return res.status(400).json({ error: `too many items (${MAX_ITEMS} max)` });
    for (let i = 0; i < items.length; i++) {
      const err = validateItem(items[i], i);
      if (err) return res.status(400).json({ error: err });
    }
    const id = genId('radar');
    await query({
      text: `INSERT INTO radar_snapshots (id, channel_id, scope, items, created_by)
             VALUES ($1,$2,$3,$4,$5)`,
      values: [id, req.params.channelId, String(scope).slice(0, 40), JSON.stringify(items), req.user?.id || null]
    });
    await audit({ userId: req.user?.id, action: 'radar.snapshot', targetType: 'channel', targetId: req.params.channelId, detail: { items: items.length }, ip: req.ip });
    const outliers = items.map((it, i) => ({ id: `${id}_${i}`, channelId: req.params.channelId, ...it }));
    res.status(201).json({ id, outliers });
  }));

  return router;
}
