import path from 'node:path';
import fs from 'node:fs';
import { ModeHarness } from '../../apps/api/src/harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageConcat, stageFinalize
} from '../../apps/api/src/pipeline/stages.mjs';
import { ensureDir, resolutionFor, staticSegment } from '../../apps/api/src/engines/ffmpeg.mjs';
import { escapeHtml } from '../_shared/index.mjs';

// Screen Demo engine: each narration step renders as a self-contained
// "screen" (terminal-styled HTML, product palette) captured with headless
// Chromium — a real screen-capture demo, fully offline.
export class ScreenDemoEngine extends ModeHarness {
  static id = 'screen_demo';
  static modeId = 'screen_demo';
  static engineId = 'playwright';
  static label = 'Browser screen capture with overlays';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'capture_plan', 'playwright_capture', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'capture_plan') {
      const htmlDir = path.join(ctx.dirs.run, 'html');
      ensureDir(htmlDir);
      const total = ctx.script.scenes.length;
      ctx.script.scenes.forEach((scene, i) => {
        const steps = String(scene.narration || '')
          .split(/(?<=[.!?])\s+/)
          .map(s => s.trim())
          .filter(Boolean);
        const html = [
          '<!doctype html><html><head><meta charset="utf-8"><style>',
          'html,body{margin:0;padding:0;width:100%;height:100%;background:#110e08;overflow:hidden}',
          '.screen{box-sizing:border-box;width:100%;height:100%;display:flex;flex-direction:column;justify-content:center;',
          'padding:7% 9%;font-family:ui-monospace,"Cascadia Code",Consolas,Menlo,monospace;color:#f4f1ea}',
          '.bar{display:flex;gap:10px;align-items:center;margin-bottom:4.5%}',
          '.dot{width:14px;height:14px;border-radius:50%}',
          '.kicker{color:#8a8781;font-size:2.2vw;letter-spacing:.18em;text-transform:uppercase}',
          'h1{color:#ccff00;font-size:5.4vw;line-height:1.12;margin:0 0 4.5%;word-break:break-word;font-weight:800}',
          'ol{margin:0;padding-left:6%}',
          'li{font-size:2.6vw;line-height:1.7;margin-bottom:2.4%}',
          'li::marker{color:#ccff00;font-weight:700}',
          '.step{position:absolute;top:4.5%;right:6%;color:#57534a;font-size:1.9vw}',
          '</style></head><body><div class="screen">',
          '<div class="bar">',
          '<span class="dot" style="background:#ff5f56"></span>',
          '<span class="dot" style="background:#ffbd2e"></span>',
          '<span class="dot" style="background:#27c93f"></span>',
          '</div>',
          `<div class="kicker">${escapeHtml(ctx.topic)}</div>`,
          `<h1>${escapeHtml(scene.on_screen || steps[0] || 'Step')}</h1>`,
          `<ol>${steps.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ol>`,
          `<div class="step">${i + 1} / ${total}</div>`,
          '</div></body></html>'
        ].join('');
        const htmlPath = path.join(htmlDir, `screen_${String(i).padStart(3, '0')}.html`);
        fs.writeFileSync(htmlPath, html);
        scene.capture = { htmlPath };
      });
      return ctx;
    }
    if (stage === 'playwright_capture') {
      let chromium;
      try { ({ chromium } = await import('playwright-core')); }
      catch { throw new Error('playwright-core is not installed — screen-demo cannot capture. Run: npm install playwright-core && npx playwright-core install chromium'); }
      const { width, height } = resolutionFor(ctx.formatRow.aspect_ratio);
      const shotDir = path.join(ctx.dirs.run, 'shots');
      const segDir = path.join(ctx.dirs.run, 'seg');
      ensureDir(shotDir); ensureDir(segDir);
      ctx.segments = [];
      const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb']
      });
      try {
        const page = await browser.newPage({ viewport: { width, height } });
        for (let i = 0; i < ctx.script.scenes.length; i++) {
          const scene = ctx.script.scenes[i];
          const shotPath = path.join(shotDir, `screen_${String(i).padStart(3, '0')}.png`);
          await page.goto('file://' + scene.capture.htmlPath, { waitUntil: 'load' });
          await page.evaluate(() => document.fonts.ready).catch(() => {});
          await page.waitForTimeout(120);
          await page.screenshot({ path: shotPath, type: 'png' });
          scene.visual = { path: shotPath, license: 'Locally captured screen render (no third-party rights)', source: 'local-render' };
          const segPath = path.join(segDir, `seg_${String(i).padStart(3, '0')}.mp4`);
          await staticSegment({ image: shotPath, durationSeconds: scene.duration_seconds, width, height, out: segPath });
          scene.segment_path = segPath;
          ctx.segments.push(segPath);
        }
      } finally {
        await browser.close().catch(() => {});
      }
      return ctx;
    }
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan, concat: stageConcat,
      captions: stageCaptions, finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`screen_demo: unknown stage ${stage}`);
    return fn(ctx);
  }
}
