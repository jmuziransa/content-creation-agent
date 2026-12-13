import { ModeHarness } from '../../apps/api/src/harness/contract.mjs';

// Clip Studio engine (user call, 11 Dec 2026): the opposite of the seven
// generative modes — an existing video goes in, reviewable cuts come out.
//
// The trap this file exists to avoid: copying the clip cutter into a
// harness and still writing bare source_clips rows that nothing ever
// reviews. Here the MODE owns the whole flow:
//
//   ingest    — a YouTube URL or uploaded file lands in the channel (the
//                /api/clips routes drive this; yt-dlp or the streaming
//                upload, per-channel cookies)
//   transcribe — subtitles are fetched/parsed, the transcript persisted
//   score     — the v2 scorer ranks clip-worthy moments
//   cut       — FFmpeg cuts each window; captions are burned into the
//                frame (a failed burn is RECORDED, never swallowed)
//   package   — every cut becomes a production row with real QA, visible
//                on the channel pipeline, approvable into the channel's
//                own publish targets and windows (clips-mode.mjs)
//
// The stages run inside the import worker (which owns the serial queue,
// cancellation and progress UI), NOT inside the generation-job runner:
// clips have no script/voice/render stages to schedule, and the import
// queue is the honest place for their progress. This engine class exists
// so the mode registry, wizard and capability gates treat 'clips' like
// every other mode — one mode, one engine, one stage plan.
export class ClipsEngine extends ModeHarness {
  static id = 'clips';
  static modeId = 'clips';
  static engineId = 'ffmpeg';
  static label = 'Clip Studio (source video → reviewable cuts)';
  static stagePlan() {
    return ['ingest', 'transcribe', 'score', 'cut', 'package'];
  }
  static async execute(stage, ctx) { // eslint-disable-line no-unused-vars
    // The import worker executes the real work (see domain/clips/service.mjs
    // and clips-mode.mjs); the generation runner never schedules jobs on a
    // clips-mode channel — its 'generate' button is the import form. If a
    // stray job ever lands here, fail loudly instead of pretending to run.
    throw new Error(`clips: generation jobs are not supported in this mode — import a source video instead (stage ${stage})`);
  }
}
