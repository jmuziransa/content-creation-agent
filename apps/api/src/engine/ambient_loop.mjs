import path from 'node:path';
import { ModeHarness } from '../harness/contract.mjs';
import {
  stagePlan, stageScript, stagePackaging, stageVoice, stageScenePlan,
  stageCaptions, stageQA, stageConcat, stageFinalize
} from '../pipeline/stages.mjs';
import { ambientSvgFor, framesStage } from './_shared.mjs';

// Ambient Loop engine: seamless calming loops, long by design. Narration
// covers its natural span; scene durations then stretch to the format
// target with the music bed rebuilt at full length.
export class AmbientLoopEngine extends ModeHarness {
  static id = 'ambient_loop';
  static modeId = 'ambient_loop';
  static engineId = 'ffmpeg';
  static label = 'Seamless calm loops';
  static stagePlan() {
    return ['plan', 'script', 'packaging', 'voice', 'scene_plan', 'ambient_frames', 'concat', 'captions', 'finalize', 'qa'];
  }
  static async execute(stage, ctx) {
    if (stage === 'voice') {
      await stageVoice(ctx);
      const target = Math.max(ctx.formatRow.max_duration_seconds || ctx.totalDuration, ctx.totalDuration);
      if (target > ctx.totalDuration) {
        const factor = target / ctx.totalDuration;
        let cursor = 0;
        for (const scene of ctx.script.scenes) {
          scene.duration_seconds = scene.duration_seconds * factor;
          scene.start = cursor;
          scene.end = cursor + scene.duration_seconds;
          cursor = scene.end;
        }
        ctx.totalDuration = cursor;
        // re-select the bed at full length (the shared stage synthesized
        // one for the natural narration span)
        const music = ctx.providers.music;
        if (music && ctx.bgmPath) {
          try {
            const { createMusicAdapter } = await import('../domain/providers/adapters/music.mjs');
            const madapter = createMusicAdapter({ providerId: music.providerId, extra: music.extra });
            const bed = await madapter.select({ mood: 'calm', durationSeconds: ctx.totalDuration, outDir: path.join(ctx.dirs.run, 'music') });
            ctx.bgmPath = bed.audioPath;
            ctx.licenseMusic = bed.license;
          } catch (e) { ctx.warnings.push(`music skipped: ${e.message}`); }
        }
      }
      return ctx;
    }
    if (stage === 'concat') {
      const { concatSegments, mixAudio } = await import('../engines/ffmpeg.mjs');
      ctx.videoPath = path.join(ctx.dirs.run, 'visual.mp4');
      await concatSegments({ segmentFiles: ctx.segments, out: ctx.videoPath });
      const mixedAudio = path.join(ctx.dirs.run, 'audio_final.m4a');
      await mixAudio({ narration: ctx.narrationPath, music: ctx.bgmPath, out: mixedAudio, masterLufs: -14, padToSeconds: ctx.totalDuration });
      ctx.finalAudioPath = mixedAudio;
      return ctx;
    }
    const fn = {
      plan: stagePlan, script: stageScript, packaging: stagePackaging,
      voice: stageVoice, scene_plan: stageScenePlan,
      ambient_frames: framesStage({ buildSvg: ambientSvgFor, motion: 'kenburns' }),
      captions: stageCaptions, finalize: stageFinalize, qa: stageQA
    }[stage];
    if (!fn) throw new Error(`ambient_loop: unknown stage ${stage}`);
    return fn(ctx);
  }
}
