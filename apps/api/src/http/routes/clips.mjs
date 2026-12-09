import express, { Router } from 'express';
import { h } from '../middleware.mjs';
import {
  createImport, createUploadImport, listImports, getImport, deleteImport,
  clipsToolStatus, cookiesStatus, saveCookies, clearCookies
} from '../../domain/clips/service.mjs';

// Clip Studio routes: paste a YouTube link → the API downloads it, analyzes
// the subtitles and cuts multiple shareable clips.

export function clipsRouter() {
  const router = Router();

  router.get('/status', h(async (req, res) => {
    res.json({ ...clipsToolStatus(), cookies: cookiesStatus() });
  }));

  // ── cookies.txt: upload / status / clear (QA round 2) ─────────────────
  // The import command picks the file up automatically once it exists.
  router.get('/cookies', h(async (req, res) => {
    res.json(cookiesStatus());
  }));

  router.post('/cookies', express.raw({ type: 'application/octet-stream', limit: '2mb' }), h(async (req, res) => {
    if (!req.body || !req.body.length) return res.status(400).json({ error: 'empty file' });
    res.status(201).json(saveCookies(req.body));
  }));

  router.delete('/cookies', h(async (req, res) => {
    res.json(clearCookies());
  }));

  // ── direct video upload fallback (QA round 2) ────────────────────────
  // Raw octet-stream with the filename in x-filename; the options ride in
  // the query string. Same job flow as a pasted link, minus yt-dlp.
  router.post('/upload', express.raw({ type: 'application/octet-stream', limit: '800mb' }), h(async (req, res) => {
    const { count, min_duration, max_duration, variant } = req.query;
    const created = await createUploadImport({
      filename: req.headers['x-filename'] || 'upload.mp4',
      buffer: req.body,
      count: Number(count) || 5,
      minDuration: Number(min_duration) || 15,
      maxDuration: Number(max_duration) || 60,
      variant: variant === 'vertical' ? 'vertical' : 'source'
    }, { userId: req.auth?.user?.id || req.user?.id, ip: req.ip });
    res.status(201).json(created);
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
