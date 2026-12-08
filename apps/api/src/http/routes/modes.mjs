import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODE_MANIFESTS, getMode } from '../../domain/modes/manifests.mjs';
import { STICKMAN_STYLE, KINETIC_STYLE } from '../../../../../packages/style-engines/src/index.mjs';
import { h } from '../middleware.mjs';

// Modes API (user call: "each mode has its own way of displaying — the channel
// page must bring out mode-specific things"). GET /api/modes lists the catalog;
// GET /api/modes/:id/manifest returns what the harness ACTUALLY contains:
// the sounds/effects JSON, the stock sources, the style constants, the sub-kits
// (stickman 2d/3d/maps, animations geo) and the QA gates — real files, read at
// request time, so the channel page always tells the truth about the engine.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const HARNESS_ROOT = path.join(ROOT, 'harnesses');

function readJsonIfExists(rel) {
  const abs = path.join(HARNESS_ROOT, rel);
  try { return JSON.parse(fs.readFileSync(abs, 'utf8')); } catch { return null; }
}

function listDirIfExists(rel) {
  const abs = path.join(HARNESS_ROOT, rel);
  try { return fs.readdirSync(abs).filter(f => !f.startsWith('.')); } catch { return []; }
}

// Mode-specific style payloads the channel page renders. Everything here is
// data the engines really use — sourced from the harness folders and the
// style-engine constants (stickman rulebook, kinetic theme rules).
function harnessExtras(modeId) {
  const sounds = readJsonIfExists(`${modeId}/sounds/sounds.json`);
  const effects = readJsonIfExists(`${modeId}/effects/effects.json`);
  const sources = readJsonIfExists(`${modeId}/sources.json`);

  const extras = { sounds, effects, sources };

  if (modeId === 'stickman') {
    extras.style = STICKMAN_STYLE;
    extras.kits = {
      '2d': listDirIfExists('stickman/2d'),
      '3d': listDirIfExists('stickman/3d'),
      maps: listDirIfExists('stickman/maps'),
      assets: listDirIfExists('stickman/assets')
    };
  }
  if (modeId === 'kinetic') {
    extras.style = KINETIC_STYLE;
  }
  if (modeId === 'animations') {
    extras.kits = { geo: listDirIfExists('animations/geo') };
  }
  return extras;
}

export function modesRouter() {
  const router = Router();

  router.get('/', h(async (_req, res) => {
    res.json({
      modes: MODE_MANIFESTS.map(m => ({
        id: m.id, label: m.label, description: m.description,
        formats: m.formats, aspectRatios: m.aspectRatios,
        duration: m.duration, capabilities: m.capabilities,
        qa: m.qa, disclosure: m.disclosure, costProfile: m.costProfile
      }))
    });
  }));

  router.get('/:id/manifest', h(async (req, res) => {
    const mode = getMode(req.params.id);
    if (!mode) return res.status(404).json({ error: 'unknown mode' });
    const manifest = {
      id: mode.id,
      label: mode.label,
      description: mode.description,
      formats: mode.formats,
      aspectRatios: mode.aspectRatios,
      duration: mode.duration,
      capabilities: mode.capabilities,
      qa: mode.qa,
      disclosure: mode.disclosure,
      costProfile: mode.costProfile,
      harness: harnessExtras(mode.id)
    };
    res.json(manifest);
  }));

  return router;
}
