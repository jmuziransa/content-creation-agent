import path from 'node:path';
import { ModeHarness } from '../harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageKenburns, stageConcat, stageImageGen,
  stageStockSearch, stageFinalize, stageBroll
} from '../pipeline/stages.mjs';
import { ensureDir, resolutionFor } from '../engines/ffmpeg.mjs';

// Hybrid engine: stock evidence shots mixed with video b-roll (and AI
// inserts when an image provider is bound). Even scenes get related video
// clips while narrating; odd scenes keep stock stills.
export class HybridEngine extends ModeHarness {
  static id = 'hybrid';
  static modeId = 'hybrid';
  static engineId = 'ffmpeg';
  static label = 'Stock stills + b-roll clips (+ AI inserts)';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'broll_search', 'image_gen', 'kenburns', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'broll_search') return stageBroll(ctx, { onlyEvenScenes: true });
    if (stage === 'image_gen') {
      // AI inserts replace the even scenes' stock stills only when an image
      // provider is actually bound; the b-roll clips stay untouched.
      const p = ctx.providers.image;
      if (!p || !p.secret) return ctx; // free path: keep stock + b-roll
      const original = ctx.script.scenes.map(s => ({ ...s }));
      const aiTargets = original.map((s, i) => ({ s, i })).filter(({ s, i }) => i % 2 === 0 && !s.visual?.kind);
      if (aiTargets.length) {
        const sub = await stageImageGen({ ...ctx, script: { ...ctx.script, scenes: aiTargets.map(t => t.s) } });
        for (let k = 0; k < aiTargets.length; k++) {
          if (sub.script.scenes[k].visual) ctx.script.scenes[aiTargets[k].i].visual = sub.script.scenes[k].visual;
        }
      }
      return ctx;
    }
    if (stage === 'kenburns') {
      // only still-image scenes need kenburns; b-roll scenes already have segments
      const stills = ctx.script.scenes.filter(s => !s.visual?.kind && !s.segment_path);
      if (stills.length) {
        await stageKenburns({ ...ctx, script: { ...ctx.script, scenes: stills } });
      }
      return ctx;
    }
    if (stage === 'concat') {
      const { concatSegments, mixAudio } = await import('../engines/ffmpeg.mjs');
      ctx.videoPath = path.join(ctx.dirs.run, 'visual.mp4');
      await concatSegments({ segmentFiles: ctx.script.scenes.map(s => s.segment_path).filter(Boolean), out: ctx.videoPath });
      const mixedAudio = path.join(ctx.dirs.run, 'audio_final.m4a');
      await mixAudio({ narration: ctx.narrationPath, music: ctx.bgmPath, out: mixedAudio, masterLufs: -14 });
      ctx.finalAudioPath = mixedAudio;
      return ctx;
    }
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan, captions: stageCaptions,
      finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`hybrid: unknown stage ${stage}`);
    return fn(ctx);
  }
}
