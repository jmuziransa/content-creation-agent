import { Router } from 'express';
import { h } from '../middleware.mjs';
import {
  createImport, listImports, getImport, deleteImport, clipsToolStatus
} from '../../domain/clips/service.mjs';

// Clip Studio routes: paste a YouTube link → the API downloads it, analyzes
// the subtitles and cuts multiple shareable clips.

export function clipsRouter() {
  const router = Router();

  router.get('/status', h(async (req, res) => {
    res.json(clipsToolStatus());
  }));

  router.get('/', h(async (req, res) => {
    res.json({ imports: await listImports() });
  }));

  router.post('/', h(async (req, res) => {
    const { url, count, min_duration, max_duration, variant } = req.body || {};
    const created = await createImport({
      url,
      count: Number(count) || 5,
      minDuration: Number(min_duration) || 15,
      maxDuration: Number(max_duration) || 60,
      variant: variant === 'vertical' ? 'vertical' : 'source'
    }, { userId: req.auth?.user?.id, ip: req.ip });
    res.status(201).json(created);
  }));

  router.get('/:id', h(async (req, res) => {
    const imp = await getImport(req.params.id);
    if (!imp) return res.status(404).json({ error: 'import not found' });
    res.json(imp);
  }));

  router.delete('/:id', h(async (req, res) => {
    res.json(await deleteImport(req.params.id));
  }));

  return router;
}
