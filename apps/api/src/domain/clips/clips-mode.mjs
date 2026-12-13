import { one, many, query } from '../../db/pool.mjs';
import { id as genId } from '../../db/ids.mjs';
import path from 'node:path';
import { config } from '../../config.mjs';
import { probeDuration } from '../../media/ffmpeg.mjs';
import { notify } from '../notifications/service.mjs';
import { emitEvent } from '../webhooks/service.mjs';

// Clips-mode bridge (user call, 11 Dec 2026 round): when a channel is
// locked in the 'clips' mode, every cut an import produces is promoted to
// a REVIEWABLE PRODUCTION — it appears on the channel's pipeline, passes
// real QA, and can be approved into the same publish targets/windows the
// generative modes use. source_clips stays the raw record; the production
// is the publishable artifact.
//
// This deliberately does NOT force clips through stageScript/stageVoice:
// a clip's script IS its transcript, its voice IS the source audio. The
// stage plan for this mode is ingest → transcribe → score → cut → package
// (see harnesses/clips/engine.mjs), and this module is the 'package' step
// the import worker calls.

export async function createClipProductions({ channelId, importId, clips, sourceTitle, sourceUrl, lang }) {
  if (!clips?.length) return [];
  const channel = await one({
    text: `SELECT * FROM channels WHERE id=$1`,
    values: [channelId]
  });
  if (!channel) return [];
  const fmt = await one({
    text: `SELECT * FROM channel_formats WHERE channel_id=$1 AND format='short'`,
    values: [channelId]
  });
  const aspect = fmt?.aspect_ratio || '9:16';
  const fmtMax = Number(fmt?.max_duration_seconds) || 60;

  const created = [];
  for (const clip of clips) {
    const clipRow = await one({
      text: `SELECT video_path, thumbnail_path FROM source_clips WHERE id=$1`,
      values: [clip.id]
    });
    if (!clipRow?.video_path) continue;

    // real QA on the actual artifact: duration from the file itself, the
    // channel's format max as the honest bound (a clip longer than the
    // channel's own short bound is a warning, not a silent pass)
    let duration = 0;
    try {
      duration = Number(await probeDuration(path.join(config.dataDir, clipRow.video_path))) || clip.duration || 0;
    } catch { duration = clip.duration || 0; }
    const checks = [];
    const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: detail || '' });

    add('video_rendered', duration > 0.5, `${duration.toFixed(1)}s`);
    add('duration_within_bounds', duration <= fmtMax, `clip ${duration.toFixed(1)}s vs channel short bound ${fmtMax}s`);
    add('captions_burned', !clip.captionError, clip.captionError || 'captions burned into the frame');
    const quality = {
      checks,
      passed: checks.every(c => c.ok),
      warnings: [],
      score: Math.round(100 * checks.filter(c => c.ok).length / Math.max(1, checks.length))
    };

    const prodId = genId('prod');
    await query({
      text: `INSERT INTO productions (id, channel_id, format, title, script, packaging, mode_id, harness_id, engine_id,
               duration_seconds, aspect_ratio, video_path, thumbnail_path, simulated, status, review_status, quality, provenance, disclosure)
             VALUES ($1,$2,'short',$3,$4,$5,'clips','clips','ffmpeg',$6,$7,$8,$9,$10,CASE WHEN $10 THEN 'needs_attention' ELSE 'needs_review' END,'pending',$11,$12,$13)`,
      values: [prodId, channelId,
        clip.title || sourceTitle || 'clip',
        JSON.stringify({ transcript: clip.text, lang: lang || null, scenes: [] }),
        JSON.stringify({ title: clip.title, hook: clip.hook, score: clip.score, reason: clip.reason, source_clip_id: clip.id, source_import_id: importId }),
        duration, aspect, clipRow.video_path, clipRow.thumbnail_path,
        // simulated = failed QA: a clip without captions or past the bound
        // can never be approved, exactly like a generative production that
        // failed its checks
        !quality.passed,
        JSON.stringify(quality),
        JSON.stringify({
          claims: [],
          visuals: [{ scene: 0, license: 'source video (user-provided upload/link)', source: sourceUrl || 'upload', credit: null }],
          prompt: null,
          musicLicense: null,
          gates: { factReview: false, mediaRights: false },
          note: 'Clip cut from a source video — the transcript is the source subtitles, not generated text.'
        }),
        JSON.stringify({ syntheticMedia: false, note: 'Cut from a real source video; no synthetic visuals or voice.' })
      ]
    });
    await query({
      text: `UPDATE source_clips SET production_id=$2 WHERE id=$1`,
      values: [clip.id, prodId]
    }).catch(() => {
      // the column ships with migration 014; if it is ever missing, the
      // link is still discoverable through packaging.source_clip_id
    });
    created.push({ id: prodId, title: clip.title, passed: quality.passed });
  }

  // Approval-gate parity with the generative modes (the wizard's promise):
  // a channel with approvalRequired OFF auto-approves QA-passed productions
  // through the real approve flow, so publish targets are created against
  // the channel's windows without a human click. QA-failed clips and any
  // auto-approve error keep the human review path.
  if (channel.gates?.approvalRequired === false) {
    const { approveProduction } = await import('../publishing/planner.mjs');
    for (const c of created.filter(c => c.passed)) {
      try {
        await approveProduction(c.id, {
          userId: null,
          notes: 'auto-approved: channel has the approval gate turned off and the clip passed QA',
          visibility: 'public',
          scheduledFor: null // the planner picks the channel's next window
        });
        c.autoApproved = true;
      } catch (e) {
        console.warn('[clips-mode] auto-approve failed, leaving for human review:', String(e?.message || e).slice(0, 200));
      }
    }
  }

  if (created.length) {
    const good = created.filter(c => c.passed).length;
    const auto = created.filter(c => c.autoApproved).length;
    const all = auto === created.length;
    await notify({
      channelId,
      type: all ? 'publish_queued' : 'review_required',
      level: 'info',
      title: all ? 'Clips auto-approved' : 'Clips ready for review',
      message: all
        ? `${created.length} clip${created.length === 1 ? '' : 's'} from "${sourceTitle || 'the source'}" passed QA and were auto-approved (approval gate off) — publish targets queued for the channel's windows.`
        : `${created.length} clip${created.length === 1 ? '' : 's'} cut from "${sourceTitle || 'the source'}" — ${good} passed QA and ${created.length - good} flagged (captions/duration). Review and approve the ones you want to publish.`,
      data: { import_id: importId, productions: created.map(c => c.id) }
    });
    await emitEvent({
      channelId,
      event: all ? 'review.approved' : 'review.required',
      payload: { import_id: importId, clips: created.length, passed: good, auto_approved: auto, production_ids: created.map(c => c.id) }
    }).catch(() => {});
  }
  return created;
}

// List productions that belong to a clips-mode channel's content tab —
// same shape as the generative modes' content list so the pipeline page
// renders them identically.
export async function listClipProductions({ channelId, limit = 50 } = {}) {
  return many({
    text: `SELECT id, format, title, duration_seconds, aspect_ratio, status, review_status, simulated,
                  video_path, thumbnail_path, quality, created_at
           FROM productions
           WHERE channel_id=$1 AND mode_id='clips'
           ORDER BY created_at DESC LIMIT $2`,
    values: [channelId, Math.min(200, limit)]
  });
}
