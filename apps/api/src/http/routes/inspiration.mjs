import { Router } from 'express';
import { h } from '../middleware.mjs';
import {
  createTarget, listTargets, getTarget, deleteTarget,
  generateBriefs, adoptBrief, inspirationToolStatus
} from '../../domain/inspiration/service.mjs';

// Inspiration routes: study booming channels (formula extraction from public
// metadata), then generate structure-only briefs re-targeted to the user's
// niche — same formula, new expression, no copied content.

export function inspirationRouter() {
  const router = Router();

  router.get('/status', h(async (_req, res) => {
    res.json(inspirationToolStatus());
  }));

  router.get('/', h(async (_req, res) => {
    res.json({ targets: await listTargets() });
  }));

  router.post('/', h(async (req, res) => {
    const { url, niche } = req.body || {};
    const created = await createTarget({ url, niche }, { userId: req.user?.id });
    res.status(201).json(created);
  }));

  router.get('/:id', h(async (req, res) => {
    const target = await getTarget(req.params.id);
    if (!target) return res.status(404).json({ error: 'target not found' });
    res.json({ target });
  }));

  router.post('/:id/briefs', h(async (req, res) => {
    const { count, channelId } = req.body || {};
    const result = await generateBriefs(req.params.id, { count, channelId }, { userId: req.user?.id });
    res.status(201).json(result);
  }));

  router.post('/briefs/:briefId/adopt', h(async (req, res) => {
    const { channelId, format } = req.body || {};
    if (!channelId) return res.status(400).json({ error: 'channelId required' });
    const adopted = await adoptBrief(req.params.briefId, { channelId, format }, { userId: req.user?.id });
    res.status(201).json(adopted);
  }));

  router.delete('/:id', h(async (req, res) => {
    await deleteTarget(req.params.id, { userId: req.user?.id });
    res.status(204).end();
  }));

  return router;
}
