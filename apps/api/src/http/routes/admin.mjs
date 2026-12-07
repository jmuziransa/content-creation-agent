import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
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
    res.json({ ok: true, restored, note: 'schema_migrations was left as-is; pending migrations re-run on next boot if needed' });
  }));

  return router;
}
