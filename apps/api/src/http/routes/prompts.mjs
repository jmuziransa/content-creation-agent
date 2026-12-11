import { Router } from 'express';
import { requireRole, h } from '../middleware.mjs';
import {
  PROMPT_STAGES, listPrompts, savePrompt, activatePrompt,
  listGoldenSamples, createGoldenSample, deleteGoldenSample, runGoldenSamples, seedDefaults,
  renderPrompt
} from '../../domain/prompts/service.mjs';
import { MODE_MANIFESTS } from '../../domain/modes/manifests.mjs';

// Prompt registry routes (plan §20.6). Editors can view and test; only
// admins can activate versions — a prompt change alters what every
// generation produces, so activation is a guarded act.

export function promptsRouter() {
  const router = Router();

  router.get('/', h(async (req, res) => {
    const modeId = req.query.modeId || null;
    let prompts = await listPrompts({ modeId });
    if (prompts.length === 0) {
      // first visit: surface bundled defaults as the baseline
      await seedDefaults({ modeId });
      prompts = await listPrompts({ modeId });
    }
    res.json({ stages: PROMPT_STAGES, modes: MODE_MANIFESTS.map(m => m.id), prompts });
  }));

  router.post('/', requireRole('admin'), h(async (req, res) => {
    const { modeId, stage, name, template, system, notes, activate } = req.body || {};
    const result = await savePrompt({ modeId, stage, name, template, system, notes, activate: activate !== false }, { userId: req.user.id, ip: req.ip });
    res.status(201).json(result);
  }));

  router.post('/:id/activate', requireRole('admin'), h(async (req, res) => {
    res.json(await activatePrompt(req.params.id, { userId: req.user.id, ip: req.ip }));
  }));

  // QA round 2: test-render a template against a sample topic — the same
  // renderer the pipeline uses, zero model calls, instant and deterministic.
  // Open to any authenticated user (viewers included): it only substitutes
  // variables, nothing is saved and no prompt is activated.
  router.post('/test', h(async (req, res) => {
    const { modeId = 'kinetic', template = '', topic = 'why the sky is blue' } = req.body || {};
    if (!String(template).trim()) return res.status(400).json({ error: 'template required' });
    if (String(template).length > 20_000) return res.status(400).json({ error: 'template too long' });
    const rendered = renderPrompt(String(template), {
      topic: String(topic).slice(0, 200) || 'why the sky is blue',
      format: 'short',
      durationSeconds: 45,
      channelName: 'Demo channel',
      niche: 'curious science',
      mode: String(modeId).slice(0, 40),
      // variables the other pipeline stages reference (plan → scenes,
      // packaging → title, qa/stock_search → script) — supplied so a sample
      // render is fully substituted instead of showing leftover {{vars}}
      scenes: 5,
      title: 'Why the sky is blue',
      script: 'Narration sample used for test rendering.'
    });
    res.json({ rendered, chars: rendered.length });
  }));

  router.get('/golden', h(async (req, res) => {
    res.json({ samples: await listGoldenSamples({ modeId: req.query.modeId || null }) });
  }));

  router.post('/golden', requireRole('admin'), h(async (req, res) => {
    const { modeId, stage, name, input, expected, notes } = req.body || {};
    const id = await createGoldenSample({ modeId, stage, name, input, expected, notes }, { userId: req.user.id, ip: req.ip });
    res.status(201).json({ id });
  }));

  router.delete('/golden/:id', requireRole('admin'), h(async (req, res) => {
    res.json(await deleteGoldenSample(req.params.id, { userId: req.user.id, ip: req.ip }));
  }));

  router.post('/golden/run', h(async (req, res) => {
    const { modeId, stage } = req.body || {};
    if (!modeId) return res.status(400).json({ error: 'modeId required' });
    res.json(await runGoldenSamples({ modeId, stage: stage || null }));
  }));

  router.post('/seed-defaults', requireRole('admin'), h(async (req, res) => {
    const n = await seedDefaults({ modeId: req.body?.modeId || null });
    res.json({ seeded: n });
  }));

  return router;
}
