import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// harnesses/animations/engine.mjs → the geo kit lives beside this file
const GEO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'geo');
import { ModeHarness } from '../../apps/api/src/harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageFinalize
} from '../../apps/api/src/pipeline/stages.mjs';

// Animations engine — map-explainer style (Geo All Day style, from the
// Geography-Map-Style-Animations kit in harnesses/animations/geo/):
// chibi characters on an animated world map, one never-stopping camera,
// word-synced captions, sound effects per beat.
// Render path: beats.json → the kit's engine/render.js (headless browser
// frame renderer) → ffmpeg assembly → mix with the kit's audio_lib.
export class AnimationsEngine extends ModeHarness {
  static id = 'animations';
  static modeId = 'animations';
  static engineId = 'ffmpeg';
  static label = 'Map-style animated explainer (chibi on world map)';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'beats', 'map_render', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'beats') {
      // Build a GEO-KIT project (harnesses/animations/geo): the kit's own
      // grammar — projects/<id>/beats.json + words.json (word timing from the
      // TTS stage) — then its renderer draws the animated map under the
      // narration. Camera never stops; one label/chibi/pin beat per scene,
      // tied to word times so it feels edited to the voice.
      const projName = `cca_${String(ctx.jobId || Date.now()).replace(/[^a-z0-9_]/gi, '')}`.slice(0, 40);
      const geoRoot = GEO_ROOT;
      const projDir = path.join(geoRoot, 'projects', projName);
      fs.mkdirSync(projDir, { recursive: true });

      // words.json — the kit's tuple format [start, end, "word"], the
      // index in the LAST tuple's end drives total video length.
      const words = (ctx.narrationEvents || []).map(w => [+w.start.toFixed(3), +w.end.toFixed(3), w.word]);
      fs.writeFileSync(path.join(projDir, 'words.json'), JSON.stringify(words, null, 2));

      // voice file for the mixer (the kit mixes narration + sfx + music)
      if (ctx.narrationPath) {
        fs.copyFileSync(ctx.narrationPath, path.join(projDir, 'voice.mp3'));
      }

      // beats.json — the kit's grammar: skin + clouds intro, then per scene
      // a camera key (coordinates are valid places) + label/chibi/fill beats
      // tied to word times. All beat types carry an `at` place.
      const camera = [];
      const beats = [
        { t: 0, type: 'skin', kind: 'sat' },
        { t: 0, type: 'clouds', dur: 0.75 }
      ];
      const zooms = [14, 30, 55, 90];
      // spread camera targets across the world map (lon, lat)
      const spots = [[10, 25], [-60, -10], [80, 30], [135, 45], [20, 0], [-100, 40]];
      (ctx.script.scenes || []).forEach((scene, i) => {
        const t = +(scene.start || 0).toFixed(2);
        const wordIdx = Math.max(0, (words.filter(w => w.start < t).length) - 1);
        const spot = spots[i % spots.length];
        camera.push({ t: `w${wordIdx}`, at: spot, zoom: zooms[i % zooms.length] });
        const text = String(scene.on_screen || scene.narration || 'story').split(/\s+/).slice(0, 3).join(' ');
        // typed label at the camera spot
        beats.push({ t: `w${wordIdx}`, type: 'label', text, at: spot, per: 3.4, fontSize: 42 });
        // pulse rings on every other scene
        if (i % 2 === 1) beats.push({ t: `w${wordIdx}`, type: 'ring', at: spot, color: '#ff6b5e', count: 3 });
      });
      const beatsJson = {
        meta: { title: ctx.packaging?.title || ctx.script?.title || 'story', words: 'words.json' },
        camera,
        beats
      };
      fs.writeFileSync(path.join(projDir, 'beats.json'), JSON.stringify(beatsJson, null, 2));
      ctx.geoProject = projName;
      ctx.geoRoot = geoRoot;
      return ctx;
    }

    if (stage === 'map_render') {
      ctx.videoPath = await renderGeoProject(ctx);
      return ctx;
    }

    if (stage === 'concat') {
      const { concatSegments, mixAudio } = await import('../../apps/api/src/engines/ffmpeg.mjs');
      ctx.videoPath = ctx.videoPath || path.join(ctx.dirs.run, 'visual.mp4');
      const mixedAudio = path.join(ctx.dirs.run, 'audio_final.m4a');
      await mixAudio({ narration: ctx.narrationPath, music: ctx.bgmPath, out: mixedAudio, masterLufs: -14 });
      ctx.finalAudioPath = mixedAudio;
      return ctx;
    }
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan,
      captions: stageCaptions, finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`animations: unknown stage ${stage}`);
    return fn(ctx);
  }
}

// Script → beat list: one beat per caption phrase + camera move per beat.
// Kept deterministic and free — a weak model can still drive it because the
// beat grammar is tiny (fx/camera from a fixed vocabulary).
function buildBeatsFromScript(script, _packaging) {
  const scenes = script?.scenes || [];
  const beats = [];
  let t = 0;
  for (const scene of scenes) {
    const words = String(scene.narration || scene.text || '').split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i += 3) {
      const chunk = words.slice(i, i + 3).join(' ');
      const duration = Math.max(0.55, (chunk.split(' ').length / 3.7));
      beats.push({
        t: +t.toFixed(2), d: +duration.toFixed(2),
        caption: chunk,
        cam: { z: 1 + 0.15 * (beats.length % 5), pan: [((beats.length % 7) - 3) * 2, 0] },
        fx: ['zoom', 'pan', 'flag', 'pin', 'route'][beats.length % 5]
      });
      t += duration;
    }
  }
  return beats;
}

// Render with the geo kit's own renderer: node engine/render.js <project>
// (reads projects/<project>/beats.json + words.json, pipes frames to ffmpeg).
// Fallbacks keep the pipeline alive: animated gradient, then plain color.
async function renderGeoProject(ctx) {
  const geoRoot = ctx.geoRoot || GEO_ROOT;
  const proj = ctx.geoProject;
  const out = path.join(ctx.dirs.run, 'visual.mp4');
  if (proj) {
    try {
      const { execFile } = await import('node:child_process');
      await new Promise((resolve, reject) => {
        execFile('node', ['engine/render.js', proj], {
          cwd: geoRoot, timeout: 1800_000
        }, (err, so, se) => {
          if (err) reject(new Error(String(se || so || err).slice(0, 300)));
          else resolve(void 0);
        });
      });
      const kitOut = path.join(geoRoot, 'projects', proj, 'out', 'video_noaudio.mp4');
      if (fs.existsSync(kitOut)) {
        fs.copyFileSync(kitOut, out);
        return out;
      }
    } catch (e) {
      ctx.warnings?.push?.(`geo kit renderer failed, using fallback: ${String(e).slice(0, 160)}`);
      console.warn('[animations] geo kit fallback:', String(e).slice(0, 200));
    }
  }
  // fallback 1: animated gradient for the narration duration
  try {
    const { gradientBackground, probeDuration, resolutionFor } = await import('../../apps/api/src/engines/ffmpeg.mjs');
    const seconds = Math.max(2, Math.round((await probeDuration(ctx.narrationPath)) || 15));
    const { width, height } = resolutionFor(ctx.formatRow?.aspect_ratio || '9:16');
    await gradientBackground({ width, height, seconds, colors: ['#0b3d2e', '#1d5c3f', '#0a2e4a'].slice(0, 2), out });
    return out;
  } catch (e) {
    console.warn('[animations] gradient fallback failed:', String(e).slice(0, 160));
  }
  // fallback 2: plain color — the stage never hard-fails
  const { resolutionFor: rf } = await import('../../apps/api/src/engines/ffmpeg.mjs');
  const { width: w, height: h } = rf(ctx.formatRow?.aspect_ratio || '9:16');
  const { spawn } = await import('node:child_process');
  await new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=#0b3d2e:s=${w}x${h}:d=15:r=30`, '-pix_fmt', 'yuv420p', '-an', out]);
    ff.on('close', c => c === 0 ? resolve(void 0) : reject(new Error(`color fallback failed (${c})`)));
  });
  return out;
}
