import { Router } from 'express';
import path from 'node:path';
import { config } from '../../config.mjs';
import { requireRole, h } from '../middleware.mjs';
import { audit } from '../../domain/audit/service.mjs';
import { writeBackup, listBackups, restoreDatabase } from '../../domain/backup/service.mjs';

// Backup / restore routes (plan §20.8). Admin-only. One command = one JSON
// file with every table; restore is transactional. The dump never contains
// media files — copy the data/ directory for full disaster recovery.

export function adminRouter() {
  const router = Router();
  router.use(requireRole('admin'));

  // POST /api/admin/backup — dump every table to a JSON file under data/backups
  router.post('/backup', h(async (req, res) => {
    const result = await writeBackup();
    await audit({ userId: req.user.id, action: 'admin.backup', targetType: 'backup', targetId: result.name, detail: { file: result.name }, ip: req.ip });
    res.json(result);
  }));

  // GET /api/admin/backups — list available backup files
  router.get('/backups', h(async (req, res) => {
    res.json({ backups: listBackups() });
  }));

  // POST /api/admin/restore — transactional restore from a dump file.
  // Body: { file: "<name in data/backups>" } or { dump: <object> }.
  router.post('/restore', h(async (req, res) => {
    const file = req.body?.file ? path.join(config.dataDir, 'backups', path.basename(req.body.file)) : null;
    const restored = await restoreDatabase({ file, dump: req.body?.dump || null });
    await audit({ userId: req.user.id, action: 'admin.restore', targetType: 'backup', targetId: file || 'inline', detail: { tables: Object.keys(restored).length }, ip: req.ip });
    res.json({ ok: true, restored, note: 'a pre-restore snapshot was written first; schema_migrations was left as-is' });
  }));

  // ── engine recheck (audit TE-04) ────────────────────────────────────────
  // The engine probe caches settled answers, so a wrong "not installed"
  // (e.g. after installing ffmpeg) used to need a process restart to clear.
  router.post('/engines/recheck', h(async (req, res) => {
    const { resetEngineCache, listEngines } = await import('../../engines/availability.mjs');
    resetEngineCache();
    res.json({ engines: listEngines() });
  }));

  // ── jobs surface (audit NF-06) ──────────────────────────────────────────
  // The operator's only window into the queue: see, retry, cancel, dead-letter.
  router.get('/jobs', h(async (req, res) => {
    const { many } = await import('../../db/pool.mjs');
    const status = req.query.status ? String(req.query.status).split(',') : ['queued', 'running', 'scheduled'];
    const rows = await many({
      text: `SELECT id, type, channel_id, status, attempts, max_attempts, last_error,
                    locked_by, lease_until, scheduled_for, created_at, updated_at
               FROM jobs
              WHERE status = ANY($1)
              ORDER BY created_at DESC
              LIMIT 100`,
      values: [status]
    });
    res.json({ jobs: rows });
  }));

  router.post('/jobs/:id/retry', h(async (req, res) => {
    const { query } = await import('../../db/pool.mjs');
    const r = await query({
      text: `UPDATE jobs SET status='queued', attempts=0, lease_until=NULL, locked_by=NULL, last_error=NULL, updated_at=now()
              WHERE id=$1 AND status IN ('dead','failed','cancelled') RETURNING id`,
      values: [req.params.id]
    });
    if (!r.rowCount) return res.status(404).json({ error: 'job not found (or not in a retryable state)' });
    await audit({ userId: req.user.id, action: 'admin.job.retry', targetType: 'job', targetId: req.params.id, ip: req.ip });
    res.json({ ok: true });
  }));

  router.post('/jobs/:id/cancel', h(async (req, res) => {
    const { query } = await import('../../db/pool.mjs');
    const r = await query({
      text: `UPDATE jobs SET status='cancelled', lease_until=NULL, locked_by=NULL, updated_at=now()
              WHERE id=$1 AND status IN ('queued','running','scheduled') RETURNING id`,
      values: [req.params.id]
    });
    if (!r.rowCount) return res.status(404).json({ error: 'job not found (or not running)' });
    await audit({ userId: req.user.id, action: 'admin.job.cancel', targetType: 'job', targetId: req.params.id, ip: req.ip });
    res.json({ ok: true });
  }));

  router.post('/jobs/:id/dead-letter', h(async (req, res) => {
    const { query } = await import('../../db/pool.mjs');
    const r = await query({
      text: `UPDATE jobs SET status='dead', lease_until=NULL, locked_by=NULL, updated_at=now()
              WHERE id=$1 AND status <> 'dead' RETURNING id`,
      values: [req.params.id]
    });
    if (!r.rowCount) return res.status(404).json({ error: 'job not found' });
    await audit({ userId: req.user.id, action: 'admin.job.dead', targetType: 'job', targetId: req.params.id, ip: req.ip });
    res.json({ ok: true });
  }));

  return router;
}
