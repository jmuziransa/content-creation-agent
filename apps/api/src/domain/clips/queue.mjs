// Import queue (audit CS-08): Clip Studio jobs used to be fire-and-forget
// promises inside the API process — ten uploads meant ten concurrent
// yt-dlp + Whisper + FFmpeg runs competing with every /api route, and a
// restart left `processing` rows spinning forever. This is the minimal
// single-operator fix: a serial queue (concurrency 1 by default) with one
// AbortController per import so a cancel actually kills the child processes.

const MAX_CONCURRENT = Math.max(1, Number(process.env.CLIPS_CONCURRENCY || 1));

const running = new Map(); // importId → AbortController
const waiting = [];        // { importId, job, ctrl } — pumped FIFO

export function enqueue(importId, job) {
  const ctrl = new AbortController();
  waiting.push({ importId, job, ctrl });
  pump();
  return ctrl;
}

export function abort(importId) {
  const ctrl = running.get(importId) || waiting.find(w => w.importId === importId)?.ctrl;
  if (ctrl) ctrl.abort();
  return Boolean(ctrl);
}

export function isRunning(importId) {
  return running.has(importId) || waiting.some(w => w.importId === importId);
}

export function queueDepth() {
  return { running: running.size, waiting: waiting.length, maxConcurrent: MAX_CONCURRENT };
}

function pump() {
  while (running.size < MAX_CONCURRENT && waiting.length) {
    const { importId, job, ctrl } = waiting.shift();
    running.set(importId, ctrl);
    // `job` resolves when the import finishes (any status); it never rejects.
    Promise.resolve()
      .then(() => job(ctrl.signal))
      .catch(() => { /* the job records its own failure status */ })
      .finally(() => { running.delete(importId); pump(); });
  }
}
