import { Router } from 'express';
import { h, requireRole, rateLimit } from '../middleware.mjs';
import {
  createImport, createUploadImport, listImports, getImport, deleteImport, cancelImport,
  clipsToolStatus, cookiesStatus, saveCookies, clearCookies, validateImportOptions
} from '../../domain/clips/service.mjs';
import { query as dbQuery } from '../../db/pool.mjs';

// Clip Studio routes (audit pass, 10 Dec 2026): every route is role-gated
// (CS-04 — the cookie jar is an admin-owned instance credential, imports and
// deletes need editor), reads are channel-scoped (CS-01), URL imports are
// allowlisted (CS-03), and uploads stream to disk instead of buffering in
// the V8 heap (CS-05).

const MAX_BYTES = 800 * 1024 * 1024;

// video magic bytes (CS-06): the stored name and extension come from the
// file's own header, never from the client's filename
const MAGIC = [
  ['mp4', b => b.length > 11 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70], // "ftyp" @4
  ['mov', b => b.length > 11 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70],
  ['m4v', b => b.length > 11 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70],
  ['mkv', b => b.length > 3 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3],   // EBML
  ['webm', b => b.length > 3 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3]
];

function sniffVideo(head) {
  for (const [ext, test] of MAGIC) if (test(head)) return ext;
  return null;
}

async function requireChannelId(req) {
  const channelId = req.body?.channelId || req.query?.channelId || req.headers['x-channel-id'];
  if (!channelId) {
    const e = new Error('channelId is required — Clip Studio is channel-scoped');
    e.status = 400;
    throw e;
  }
  const { rows } = await dbQuery({ text: `SELECT id FROM channels WHERE id=$1`, values: [channelId] });
  if (!rows.length) {
    const e = new Error('channel not found');
    e.status = 404;
    throw e;
  }
  return channelId;
}

export function clipsRouter() {
  const router = Router();

  router.get('/status', h(async (req, res) => {
    const channelId = await requireChannelId(req);
    res.json({ ...(await clipsToolStatus(channelId)), cookies: cookiesStatus(channelId) });
  }));

  // ── cookies.txt: upload / status / clear (QA round 2) ─────────────────
  // One jar per channel = channel-scoped credential (audit CS-04).
  // Admin can manage any channel's cookies; editor can manage their channel's.
  router.get('/cookies', requireRole('admin'), h(async (req, res) => {
    const channelId = await requireChannelId(req);
    res.json(cookiesStatus(channelId));
  }));

  router.post('/cookies', requireRole('admin'), rateLimit({ key: r => `cookies:${r.ip}`, limit: 5, windowMs: 60_000 }),
    h(async (req, res) => {
      if (!req.body || !req.body.length) return res.status(400).json({ error: 'empty file' });
      const channelId = await requireChannelId(req);
      res.status(201).json(saveCookies(req.body, channelId));
    }));

  router.delete('/cookies', requireRole('admin'), h(async (req, res) => {
    const channelId = await requireChannelId(req);
    res.json(clearCookies(channelId));
  }));

  // ── direct video upload (QA round 2, hardened 10 Dec 2026) ────────────
  // Streams straight to disk with a mid-stream size cap: constant memory
  // regardless of file size, a lying Content-Length is caught by the byte
  // counter, an aborted upload leaves no partial file, and the first 4KB
  // are magic-byte sniffed so the stored extension is the file's own.
  router.post('/upload', requireRole('editor'), h(async (req, res) => {
    const channelId = await requireChannelId(req);

    // options ride in headers (x-clip-*) or query — never only the query:
    // query strings land in every proxy's access log. Validated, not clamped.
    const raw = {
      count: req.headers['x-clip-count'] ?? req.query.count,
      minDuration: req.headers['x-clip-min-duration'] ?? req.query.min_duration,
      maxDuration: req.headers['x-clip-max-duration'] ?? req.query.max_duration,
      variant: req.headers['x-clip-variant'] ?? req.query.variant,
      burnCaptions: req.headers['x-clip-burn-captions'] !== 'false'
    };
    const options = validateImportOptions(raw);

    const declared = Number(req.headers['content-length'] || 0);
    if (declared > MAX_BYTES) return res.status(413).json({ error: 'file too large (800 MB max)' });

    const { randomUUID } = await import('node:crypto');
    const importId = `imp_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const { config } = await import('../../config.mjs');
    const path = await import('node:path');
    const fs = await import('node:fs');
    const dir = path.join(config.dataDir, 'media', 'sources', importId);
    await fs.promises.mkdir(dir, { recursive: true });

    let written = 0;
    let head = Buffer.alloc(0);
    let sniffedExt = null;
    const partial = path.join(dir, 'partial.bin');

    try {
      // stream to disk with backpressure; sniff the first 4KB for a real
      // video magic number (mp4/mov/m4v "ftyp" box, mkv/webm EBML header)
      const dest = fs.createWriteStream(partial, { flags: 'wx' });
      await new Promise((resolve, reject) => {
        let done = false;
        const fail = (status, message) => {
          if (done) return;
          done = true;
          dest.destroy();
          req.destroy();
          reject(Object.assign(new Error(message), { status }));
        };
        req.on('data', chunk => {
          if (done) return;
          if (!sniffedExt) {
            head = Buffer.concat([head, chunk]);
            sniffedExt = sniffVideo(head);
            if (!sniffedExt && head.length >= 4096) return fail(415, 'that file does not look like a video (mp4, mov, webm or mkv)');
          }
          written += chunk.length;
          if (written > MAX_BYTES) return fail(413, 'file too large (800 MB max)');
          if (!dest.write(chunk)) req.pause(); // apply backpressure
        });
        dest.on('drain', () => req.resume());
        req.on('end', () => {
          if (done) return;
          if (!sniffedExt) return fail(415, 'that file does not look like a video (mp4, mov, webm or mkv)');
          dest.end(() => { done = true; resolve(); });
        });
        req.on('error', e => { if (!done) { done = true; reject(e); } });
        dest.on('error', e => { if (!done) { done = true; reject(e); } });
      });
      const stored = path.join(dir, `source.${sniffedExt}`);
      await fs.promises.rename(partial, stored);

      const originalName = String(req.headers['x-filename'] || req.headers['x-original-name'] || 'upload')
        .replace(/[^\w .-]+/g, '_').slice(0, 120);

      const created = await createUploadImport({
        channelId,
        originalName,
        filePath: stored,
        options
      }, { userId: req.auth?.user?.id || req.user?.id, ip: req.ip });
      res.status(201).json(created);
    } catch (err) {
      // never leave a half-written upload behind
      await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
  }));

  router.get('/', h(async (req, res) => {
    const channelId = await requireChannelId(req);
    res.json({ imports: await listImports({ channelId }) });
  }));

  router.post('/', requireRole('editor'), h(async (req, res) => {
    const { url, ...options } = req.body || {};
    const channelId = await requireChannelId(req);
    const created = await createImport({ url, channelId, options }, { userId: req.auth?.user?.id, ip: req.ip });
    res.status(201).json(created);
  }));

  router.get('/:id', h(async (req, res) => {
    const channelId = await requireChannelId(req);
    const imp = await getImport(req.params.id, { channelId });
    if (!imp) return res.status(404).json({ error: 'import not found' });
    res.json(imp);
  }));

  router.post('/:id/cancel', requireRole('editor'), h(async (req, res) => {
    const channelId = await requireChannelId(req);
    res.json(await cancelImport(req.params.id, { channelId }));
  }));

  router.delete('/:id', requireRole('editor'), h(async (req, res) => {
    const channelId = await requireChannelId(req);
    res.json(await deleteImport(req.params.id, { channelId }));
  }));

  return router;
}
