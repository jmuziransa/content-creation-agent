import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

// Render-backend availability — "is the tool this mode renders with
// installed on THIS machine?".
//
// This used to be `src/engines/registry.mjs`, sitting one directory name
// away from `src/engine/` (the mode → engine-class registry, now
// `src/engines/registry.mjs`). Two files called "the engine registry", one
// letter apart, answering different questions (audit BE-19). The renderer
// probes live here; the mode → engine-class mapping lives next door.
//
// Availability is probed honestly — uninstalled backends report
// available:false with a reason; channels simply cannot pick them yet.

// Probes distinguish "absent" (permanent, cacheable) from "did not answer"
// (load-related, never cached — TE-04: a timed-out probe cached for the
// process lifetime made readiness lie and made the suite flaky).
function probeBinary(bin, timeoutMs = 15_000) {
  const res = spawnSync(bin, ['-version'], { timeout: timeoutMs, encoding: 'utf8' });
  if (res.error?.code === 'ENOENT') return { available: false, permanent: true, reason: `${bin} is not on PATH` };
  if (res.error?.code === 'ETIMEDOUT' || res.signal) return { available: false, permanent: false, reason: `${bin} did not answer in time` };
  const ok = res.status === 0 || /version|ffmpeg/i.test(String(res.stderr || ''));
  return { available: ok, permanent: res.status === 0, reason: ok ? null : `${bin} exited ${res.status}` };
}

const ENGINES = {
  ffmpeg: {
    id: 'ffmpeg',
    label: 'FFmpeg (built-in)',
    description: 'System FFmpeg — assembles frames, audio and captions into the final MP4.',
    probe: () => probeBinary('ffmpeg')
  },
  svg: {
    id: 'svg',
    label: 'SVG + sharp rasterizer',
    description: 'Code-drawn SVG scenes rasterized with sharp — powers the stickman and kinetic renderers.',
    probe: () => ({ available: true, permanent: true, reason: null }) // sharp ships with the api package
  },
  remotion: {
    id: 'remotion',
    label: 'Remotion',
    description: 'React-based programmatic video. Install per-channel via @remotion/renderer.',
    probe: () => ({ available: false, permanent: true, reason: 'Remotion is installed per-channel, not probed globally' })
  },
  manim: {
    id: 'manim',
    label: 'Manim',
    description: '3Blue1Brown-style math animation engine (Python).',
    probe: () => probeBinary('manim')
  },
  blender: {
    id: 'blender',
    label: 'Blender (EEVEE)',
    description: '3D scene renderer for stickman-hybrid and programmatic worlds. Requires a local Blender install.',
    probe: () => probeBinary('blender', 20_000)
  },
  playwright: {
    id: 'playwright',
    label: 'Playwright Chromium',
    description: 'Headless browser capture for screen-demo mode.',
    probe: () => {
      // the browser binary must actually resolve — a bare cache dir is not
      // enough (playwright-core pins one exact build number)
      let execPath = '';
      try {
        const require = createRequire(import.meta.url);
        const pw = require('playwright-core');
        execPath = pw.chromium.executablePath();
      } catch { return { available: false, permanent: true, reason: 'playwright-core is not installed' }; }
      const available = Boolean(execPath) && existsSync(execPath);
      return { available, permanent: true, reason: available ? null : 'Chromium binary not found — run: npx playwright install chromium' };
    }
  }
};

const cache = new Map();

export function engineStatus(engineId) {
  if (!ENGINES[engineId]) return { id: engineId, available: false, reason: 'unknown engine' };
  const hit = cache.get(engineId);
  if (hit) return hit;
  let r = { available: false, permanent: false, reason: 'probe failed' };
  try { r = ENGINES[engineId].probe(); } catch (e) { r = { available: false, permanent: false, reason: String(e.message || e).slice(0, 200) }; }
  const entry = {
    id: engineId,
    label: ENGINES[engineId].label,
    description: ENGINES[engineId].description,
    available: Boolean(r.available),
    reason: r.available ? null : (r.reason || `${ENGINES[engineId].label} is not installed on this machine`),
    at: Date.now()
  };
  // Only settled answers are cached: available, or permanently absent.
  // A timed-out or crashed probe is load-related and must be retried —
  // caching it made readiness lie until the next process restart.
  if (entry.available || r.permanent) cache.set(engineId, entry);
  return entry;
}

export function listEngines() {
  return Object.keys(ENGINES).map(engineStatus);
}

export function resetEngineCache() {
  cache.clear();
}
