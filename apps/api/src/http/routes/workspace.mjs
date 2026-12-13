import { Router } from 'express';
import { one, query } from '../../db/pool.mjs';
import { h } from '../middleware.mjs';
import { audit } from '../../domain/audit/service.mjs';

// Workspace settings (migration 015): the /settings page's object —
// workspace name, timezone, review defaults, notification prefs, retention
// prefs — stored as one JSONB row keyed 'workspace'. Distinct from
// /api/settings (admin app_settings: retention worker keys).

const WORKSPACE_KEY = 'workspace';

const ALLOWED_TOP = new Set([
  'workspaceName', 'timezone', 'defaultReview', 'autoPublish',
  'notifications', 'retention'
]);

const ALLOWED_NOTIFICATIONS = new Set(['reviewReady', 'publishFailed', 'weeklyDigest']);
const ALLOWED_RETENTION = new Set(['auditDays', 'jobsDays', 'keepFinalVideos']);

function validTimezone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

function validate(patch) {
  if (typeof patch !== 'object' || Array.isArray(patch)) return 'settings must be an object';
  for (const [k, v] of Object.entries(patch)) {
    if (!ALLOWED_TOP.has(k)) return `unknown setting "${k}"`;
    if (k === 'workspaceName' && typeof v !== 'string') return 'workspaceName must be text';
    if (k === 'workspaceName' && String(v).length > 80) return 'workspaceName is too long (80 max)';
    if (k === 'timezone' && !validTimezone(v)) return `timezone "${v}" is not a valid IANA zone`;
    if ((k === 'defaultReview' || k === 'autoPublish') && typeof v !== 'boolean') return `${k} must be true or false`;
    if (k === 'notifications') {
      if (typeof v !== 'object' || v === null) return 'notifications must be an object';
      for (const [nk, nv] of Object.entries(v)) {
        if (!ALLOWED_NOTIFICATIONS.has(nk)) return `unknown notification pref "${nk}"`;
        if (typeof nv !== 'boolean') return `notification pref "${nk}" must be true or false`;
      }
    }
    if (k === 'retention') {
      if (typeof v !== 'object' || v === null) return 'retention must be an object';
      for (const [rk, rv] of Object.entries(v)) {
        if (!ALLOWED_RETENTION.has(rk)) return `unknown retention pref "${rk}"`;
        if (rk === 'keepFinalVideos' && typeof rv !== 'boolean') return 'keepFinalVideos must be true or false';
        if ((rk === 'auditDays' || rk === 'jobsDays') && (!Number.isFinite(Number(rv)) || Number(rv) <= 0)) {
          return `${rk} must be a positive number of days`;
        }
      }
    }
  }
  return null;
}

export function workspaceRouter() {
  const router = Router();

  router.get('/', h(async (req, res) => {
    const row = await one({ text: `SELECT value FROM workspace_settings WHERE key=$1`, values: [WORKSPACE_KEY] });
    res.json({ settings: row?.value || {} });
  }));

  router.patch('/', h(async (req, res) => {
    const patch = req.body || {};
    const err = validate(patch);
    if (err) return res.status(400).json({ error: err });
    const row = await one({ text: `SELECT value FROM workspace_settings WHERE key=$1`, values: [WORKSPACE_KEY] });
    const next = { ...(row?.value || {}), ...patch };
    // nested objects merge one level so a single pref toggle does not wipe
    // the sibling prefs the request did not mention
    for (const k of ['notifications', 'retention']) {
      if (patch[k]) next[k] = { ...(row?.value?.[k] || {}), ...patch[k] };
    }
    await query({
      text: `INSERT INTO workspace_settings (key, value, updated_by)
             VALUES ($1,$2,$3)
             ON CONFLICT (key) DO UPDATE SET value=$2, updated_by=$3, updated_at=now()`,
      values: [WORKSPACE_KEY, JSON.stringify(next), req.user?.id || null]
    });
    await audit({ userId: req.user?.id, action: 'workspace.settings.update', targetType: 'workspace', targetId: WORKSPACE_KEY, detail: patch, ip: req.ip });
    res.json({ settings: next });
  }));

  return router;
}
