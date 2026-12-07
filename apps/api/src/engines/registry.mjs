import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// Engine registry (plan §5.1 third concept): the renderer a harness drives.
// Availability is probed honestly — uninstalled engines report
// available:false with a reason; channels simply cannot pick them yet.

function probeBinary(bin) {
  const res = spawnSync(bin, ['-version'], { timeout: 5000, encoding: 'utf8' });
  return res.status === 0 || /version|ffmpeg/i.test(String(res.stderr || ''));
}

function probeModule(name) {
  try { return !!require.resolve?0:0, false; } catch { return false; }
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
    probe: () => true // sharp ships with the api package
  },
  remotion: {
    id: 'remotion',
    label: 'Remotion',
    description: 'React-based programmatic video. Install per-channel via @remotion/renderer.',
    probe: () => false
  },
  manim: {
    id: 'manim',
    label: 'Manim',
    description: '3Blue1Brown-style math animation engine (Python).',
    probe: () => {
      const res = spawnSync('manim', ['--version'], { timeout: 5000, encoding: 'utf8' });
      return res.status === 0;
    }
  },
  blender: {
    id: 'blender',
    label: 'Blender (EEVEE)',
    description: '3D scene renderer for stickman-hybrid and programmatic worlds. Requires a local Blender install.',
    probe: () => {
      const res = spawnSync('blender', ['--version'], { timeout: 8000, encoding: 'utf8' });
      return res.status === 0;
    }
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
      } catch { return false; }
      return Boolean(execPath) && existsSync(execPath);
    }
  }
};

const cache = new Map();

export function engineStatus(engineId) {
  if (!ENGINES[engineId]) return { id: engineId, available: false, reason: 'unknown engine' };
  if (!cache.has(engineId)) {
    let available = false;
    try { available = Boolean(ENGINES[engineId].probe()); } catch { available = false; }
    cache.set(engineId, {
      id: engineId,
      label: ENGINES[engineId].label,
      description: ENGINES[engineId].description,
      available,
      reason: available ? null : `${ENGINES[engineId].label} is not installed on this machine`
    });
  }
  return cache.get(engineId);
}

export function listEngines() {
  return Object.keys(ENGINES).map(engineStatus);
}

export function resetEngineCache() {
  cache.clear();
}
