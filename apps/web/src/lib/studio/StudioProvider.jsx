"use client";
// StudioProvider — the data layer of the ported Base44 studio.
//
// The context contract is EXACTLY the mock version's ({ state, ready,
// activeChannelId, setActiveChannel, approve, reject, createChannel,
// updateChannel, startImport, createJob, addIdea, updateIdea,
// updateComment, updateSettings }) and the state shape is the seed's
// camelCase one (data.js shapes "mirror the content-creation-agent API so
// the real backend can replace this file without touching the UI" — this is
// that replacement). Pages stay byte-identical.
//
// Real endpoints used:
//   GET  /api/channels                      → channels[]
//   GET  /api/channels/:id/{mode,guardrails,engagement,readiness,calendar}
//   GET  /api/channels/:id/jobs              → generation jobs
//   GET  /api/channels/:id/productions       → productions (per channel)
//   GET  /api/clips?channelId                → imports + clips
//   GET  /api/notifications                  → notifications[]
//   POST /api/channels/:id/generate          → createJob
//   POST /api/channels/:id/ideas             → addIdea
//   POST /api/channels/:id/productions/:pid/approve|reject → approve/reject
//   POST /api/channels                       → createChannel
//   PATCH /api/channels/:id                  → updateChannel
//   POST /api/clips                          → startImport
//   POST /api/channels/:id/engagement/comments/:cid/{reply,approve,reject}
//
// What has no backend stays mock/local and is marked in the hand-off list:
// operator strategy (channel.strategy), radar outliers, insights, revenue
// RPM, workspace settings persistence (updateSettings writes locally).

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { buildStages } from "@/lib/studio/data";
import { api } from "@/lib/api";

const KEY = "ccs.studio.v1";
const StudioContext = createContext(null);

function uid(prefix) {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

// ── snake_case API row → the seed's camelCase record shapes ────────────

function mapChannel(c, extra = {}) {
  const gates = c.gates || {};
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    niche: c.niche_custom || c.niche_id || "Everything",
    description: c.description || "",
    language: c.language || "en",
    timezone: c.timezone || "UTC",
    modeId: c.mode_id,
    harnessId: c.harness_id,
    engineId: c.engine_id,
    modeLocked: c.mode_locked !== false,
    status: c.status === "active" ? "live" : c.status === "paused" ? "paused" : c.status,
    costMode: c.cost_mode === "$0" ? "zero" : "standard",
    brand: {
      tone: (c.brand && c.brand.tone) || "Calm & precise",
      voice: (c.brand && c.brand.voice) || "",
      pillars: (c.brand && c.brand.pillars) || [],
      bannedTopics: (c.brand && c.brand.bannedTopics) || [],
      cta: (c.brand && c.brand.cta) || "",
      ...(c.brand || {}),
    },
    gates: {
      approvalRequired: gates.approvalRequired !== false,
      qaGate: gates.qaGate !== false,
      disclosureGate: Boolean(gates.disclosureGate ?? gates.aiDisclosure === "auto"),
    },
    monthlyBudgetCap: Number(c.monthly_budget_cap) || 50,
    perVideoCap: Number(c.per_video_cap) || 1.5,
    dryRun: Boolean(c.dry_run),
    // migration 015: operator strategy card + operatorPaused live on the row
    strategy: c.strategy || {},
    audience: c.audience || "",
    successMetric: c.success_metric || "Views",
    operatorPaused: Boolean((c.strategy || {}).operatorPaused),
    formats: (c.formats || []).map((f) => ({
      format: f.format,
      maxDurationSeconds: f.max_duration_seconds,
      aspectRatio: f.aspect_ratio,
      captionStyle: f.caption_style || "kinetic-pop",
      videosPerWeek: f.videos_per_week,
      publishWindows: f.publish_windows || [],
      platforms: (f.targets || f.platforms || []).map((t) => (typeof t === "string" ? t : t.platform)),
      enabled: f.enabled !== false,
    })),
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    ...extra,
  };
}

// API stage (plan/script/voice/scene_plan/render/captions/qa/review/publish)
// → the export's 8-stage rail (research…publish). The rail is presentational
// (done/running/failed) so a coarse mapping keeps the visual contract.
const STAGE_MAP = {
  plan: "research", script: "script", voice: "narration",
  scene_plan: "visuals", render: "video", captions: "visuals",
  qa: "qa", packaging: "qa", review: "review", publish: "publish",
};
function railStage(stage, status) {
  const mapped = STAGE_MAP[stage] || "research";
  if (status === "done" || status === "succeeded") return buildStages("publish", { complete: true });
  if (status === "failed" || status === "dead") return buildStages(mapped, { failed: true });
  return buildStages(mapped);
}

function mapProduction(p, channel) {
  const targets = (p.targets || []).map((t) => ({
    id: t.id,
    platform: t.platform,
    status: t.status === "published" ? "published" : t.status === "failed" || t.status === "dead" ? "failed" : "queued",
    scheduledFor: t.scheduled_for || null,
  }));
  let status = p.status;
  if (p.review_status === "rejected") status = "rejected";
  else if (p.status === "approved" || p.status === "publish_queued") status = "publish_queued";
  else if (p.status === "published") status = "published";
  else if (p.status === "needs_attention") status = "needs_review";
  const quality = p.quality || {};
  const checks = (quality.checks || []).map((c) => ({
    key: c.name,
    label: c.name ? String(c.name).replace(/_/g, " ") : "check",
    status: c.ok === false ? "fail" : c.ok === true ? "pass" : "warn",
    detail: c.detail || "",
  }));
  return {
    id: p.id,
    channelId: p.channel_id,
    jobId: p.job_id || null,
    format: p.format,
    title: p.title,
    topic: (p.packaging && p.packaging.title) || p.topic || p.title,
    hook: (p.packaging && p.packaging.hook) || "",
    beats: [],
    packaging: {
      title: (p.packaging && p.packaging.title) || p.title,
      description: (p.packaging && p.packaging.description) || "",
      hashtags: (p.packaging && p.packaging.hashtags) || [],
      thumbnailConcept: (p.packaging && p.packaging.thumbnailConcept) || "",
    },
    modeId: p.mode_id,
    harnessId: p.harness_id,
    engineId: p.engine_id,
    durationSeconds: Number(p.duration_seconds) || 0,
    aspectRatio: p.aspect_ratio,
    status,
    stage: status === "published" ? "publish" : status === "publish_queued" ? "publish" : status === "rejected" ? "review" : "review",
    reviewStatus: p.review_status || "pending",
    quality: {
      score: quality.score != null ? Number(quality.score) / 100 : null,
      checks,
      passed: quality.passed !== false,
    },
    provenance: {
      source: p.provenance && p.provenance.source_clip_id ? "clip" : "idea",
      importId: p.provenance && (p.provenance.source_import_id || p.provenance.import_id) || null,
      importTitle: p.provenance && p.provenance.source || "",
      sourceUrl: p.provenance && (p.provenance.source_url || p.provenance.sourceUrl) || null,
      startSeconds: p.provenance && p.provenance.start_seconds,
      endSeconds: p.provenance && p.provenance.end_seconds,
    },
    disclosure: p.disclosure || { syntheticMedia: false },
    cost: Number(p.cost) || 0,
    simulated: Boolean(p.simulated),
    createdAt: p.created_at,
    approvedAt: p.approved_at,
    publishedAt: p.published_at,
    scheduledFor: null,
    targets,
    stats: null,
    error: null,
    reviewNotes: "",
    thumbnailUrl: p.thumbnail_url || null,
    videoUrl: p.video_url || null,
    thumbnailHue: 24,
    stages: railStage(p.stage, status),
    channelName: channel ? channel.name : undefined,
  };
}

function mapJob(j, modeId) {
  return {
    id: j.id,
    channelId: j.channel_id,
    topic: j.topic,
    format: j.format,
    status: j.status === "running" ? "running" : j.status === "queued" ? "queued" : "done",
    stage: STAGE_MAP[j.stage] || j.stage || "research",
    progress: Number(j.progress) || 0,
    cost: 0,
    createdAt: j.created_at,
    startedAt: j.started_at || null,
    error: j.error || null,
    modeId: modeId || null,
  };
}

function mapImport(imp, clipsRows) {
  const st = imp.status === "done" || imp.status === "ready" ? 5 : Math.min(4, Math.max(0, imp.stageIndex ?? 0));
  return {
    id: imp.id,
    sourceUrl: imp.source_url,
    title: imp.title || "Imported video",
    channelName: imp.channel_name || "Source video",
    channelId: imp.channel_id,
    durationSeconds: Number(imp.duration_seconds) || 0,
    status: imp.status === "done" || imp.status === "ready" ? "ready" : "processing",
    stageIndex: st,
    progress: st >= 5 ? 100 : st * 20,
    cuts: imp.clip_count ?? clipsRows.length,
    transcriptLang: imp.transcript_lang || "en",
    createdAt: imp.created_at,
    completedAt: imp.completed_at,
  };
}

function mapClip(c) {
  return {
    id: c.id,
    importId: c.import_id,
    startSeconds: Number(c.start_seconds) || 0,
    endSeconds: Number(c.end_seconds) || 0,
    durationSeconds: Number(c.duration_seconds) || 0,
    score: Number(c.score) || 0,
    hookReason: c.hook_reason || c.hook_text || "",
    transcript: c.transcript_text || c.title || "",
    variant: c.variant === "vertical" ? "9:16" : "source",
    productionId: c.production_id || null,
  };
}

// ── provider ───────────────────────────────────────────────────────────

export function StudioProvider({ children }) {
  const [state, setState] = useState(null); // null = still loading
  const [activeChannelId, setActiveChannelId] = useState("all");
  const [ready, setReady] = useState(false);

  // load + normalize everything the studio pages read
  const load = useCallback(async () => {
    try {
      const [{ channels: rows }, { notifications }] = await Promise.all([
        api("/api/channels"),
        api("/api/notifications").catch(() => ({ notifications: [] })),
      ]);
      const channels = rows.map((c) => mapChannel(c));

      const [productions, jobs, imports] = await Promise.all([
        Promise.all(channels.map((ch) => api(`/api/channels/${ch.id}/productions`).catch(() => ({ productions: [] })))),
        Promise.all(channels.map((ch) => api(`/api/channels/${ch.id}/jobs`).catch(() => ({ jobs: [] })))),
        Promise.all(channels.map((ch) => api(`/api/clips?channelId=${ch.id}`).catch(() => ({ imports: [] })))),
        Promise.all(channels.map((ch) => api(`/api/channels/${ch.id}/readiness`).catch(() => null))),
      ]);

      const prodRows = productions.flatMap((r) => r.productions || []);
      const jobRows = jobs.flatMap((r) => r.jobs || []);
      const channelById = Object.fromEntries(channels.map((c) => [c.id, c]));

      // clips: fetch each import's cuts for the Clip Studio page
      const importRows = [];
      const clipRows = [];
      for (const r of imports) {
        for (const imp of r.imports || []) {
          importRows.push(imp);
          if (imp.status === "done" || imp.status === "ready") {
            try {
              const detail = await api(`/api/clips/${imp.id}?channelId=${imp.channel_id}`);
              (detail.clips || []).forEach((c) => clipRows.push(c));
            } catch { /* import detail unavailable */ }
          }
        }
      }

      // engagement (comments) — per channel, optional
      const comments = [];
      await Promise.all(channels.map(async (ch) => {
        try {
          const eng = await api(`/api/channels/${ch.id}/engagement`);
          (eng.comments || []).forEach((c) => comments.push({
            id: c.id,
            channelId: ch.id,
            productionId: c.production_id || null,
            author: c.author || "viewer",
            text: c.text || "",
            theme: c.status === "new" ? "Question" : "Testimonial",
            suggestedReply: c.reply_draft || "",
            replied: c.status === "replied",
            likes: Number(c.likes) || 0,
            createdAt: c.created_at,
          }));
        } catch { /* engagement is per-channel optional */ }
      }));

      // localStorage supplements (kept only for crash recovery between
      // loads): ideas, outliers and settings are all server-backed now
      // (migration 015) — the local copy is a stale-time fallback.
      let saved = {};
      try { saved = JSON.parse(window.localStorage.getItem(KEY) || "{}"); } catch { /* corrupt */ }

      // radar outliers (server-backed) + ideas (server-backed)
      let outliers = saved.outliers || [];
      let ideas = saved.ideas || [];
      let workspace = null;
      try {
        const [radarRes, workspaceRes] = await Promise.all([
          api("/api/radar").catch(() => null),
          api("/api/workspace").catch(() => null),
        ]);
        if (radarRes?.outliers?.length) outliers = radarRes.outliers;
        if (workspaceRes?.settings && Object.keys(workspaceRes.settings).length) workspace = workspaceRes.settings;
      } catch { /* radar/workspace optional */ }
      const ideaRows = [];
      await Promise.all(channels.map(async (ch) => {
        try {
          const r = await api(`/api/channels/${ch.id}/ideas`);
          (r.ideas || []).forEach((i) => ideaRows.push({
            id: i.id,
            channelId: i.channel_id,
            title: i.title,
            angle: i.angle || "",
            format: i.format,
            source: i.source || "manual",
            score: (i.score && typeof i.score === "object" ? i.score.total : i.score) ?? null,
            status: i.status === "new" ? "backlog" : i.status,
            createdAt: i.created_at,
          }));
        } catch { /* ideas optional per channel */ }
      }));
      if (ideaRows.length) ideas = ideaRows;

      const metricSeries = {};
      const insights = {};
      await Promise.all(channels.map(async (ch) => {
        try {
          const an = await api(`/api/channels/${ch.id}/analytics?from=${daysAgoISO(13)}&to=${todayISO()}`);
          metricSeries[ch.id] = (an.daily || []).map((d) => ({
            date: d.date,
            views: Number(d.views) || 0,
            watchSeconds: Number(d.watch_time) || 0,
            followers: 0,
          }));
          const tot = an.totals || {};
          insights[ch.id] = [];
          if (Number(tot.views) > 0) {
            insights[ch.id].push({ title: "Views are moving", detail: `${Number(tot.views).toLocaleString()} views across the window.`, metric: `${Number(tot.views).toLocaleString()} views` });
          }
        } catch { metricSeries[ch.id] = []; insights[ch.id] = []; }
      }));

      const mappedProductions = prodRows.map((p) => mapProduction(p, channelById[p.channel_id]));
      // schedule: pull each approved production's publish targets for
      // scheduledFor (the calendar + queue read it)
      await Promise.all(mappedProductions
        .filter((p) => p.status === "publish_queued")
        .map(async (p) => {
          try {
            const d = await api(`/api/channels/${p.channelId}/productions/${p.id}`);
            const t = (d.targets || []).find((x) => x.scheduled_for);
            if (t) p.scheduledFor = t.scheduled_for;
          } catch { /* no detail */ }
        }));

      setState({
        channels,
        productions: mappedProductions,
        jobs: jobRows.map((j) => mapJob(j, channelById[j.channel_id]?.modeId)),
        imports: importRows.map((imp) => mapImport(imp, clipRows.filter((c) => c.import_id === imp.id))),
        clips: clipRows.map(mapClip),
        reviews: [],
        metrics: metricSeries,
        insights,
        ideas,
        comments,
        outliers,
        settings: workspace || saved.settings || {
          workspaceName: "Content Studio",
          timezone: "UTC",
          defaultReview: true,
          autoPublish: false,
          notifications: { reviewReady: true, publishFailed: true, weeklyDigest: false },
          retention: { auditDays: 90, jobsDays: 14, keepFinalVideos: true },
        },
        notifications: (notifications || []).map((n) => ({
          id: n.id, level: n.level, title: n.title, message: n.message, data: n.data, createdAt: n.created_at,
        })),
      });
    } catch (e) {
      if (e && e.status === 401) { window.location.replace("/login"); return; }
      // API unreachable but session may exist — keep last good state
      setState((prev) => prev || {
        channels: [], productions: [], jobs: [], imports: [], clips: [],
        reviews: [], metrics: {}, insights: {}, ideas: [], comments: [],
        outliers: [], notifications: [], settings: {},
      });
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // live updates: SSE notifications trigger a reload; a slow poll backs it up
  useEffect(() => {
    let es = null;
    try {
      es = new EventSource("/api/notifications/stream");
      es.addEventListener("notification", () => load());
    } catch { /* SSE unavailable */ }
    const t = setInterval(() => { if (!document.hidden) load(); }, 15_000);
    return () => { if (es) es.close(); clearInterval(t); };
  }, [load]);

  // persist the local-only collections (ideas added, settings, outliers)
  useEffect(() => {
    if (!state) return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify({
        ideas: state.ideas, settings: state.settings, outliers: state.outliers,
      }));
    } catch { /* full */ }
  }, [state]);

  // ── actions (same signatures as the mock) ────────────────────────────

  const approve = useCallback(async (id) => {
    const p = state?.productions.find((x) => x.id === id);
    const channelId = p?.channelId;
    await api(`/api/channels/${channelId}/productions/${id}/approve`, { method: "POST", body: JSON.stringify({}) });
    await load();
  }, [state, load]);

  const reject = useCallback(async (id, notes) => {
    const p = state?.productions.find((x) => x.id === id);
    const channelId = p?.channelId;
    await api(`/api/channels/${channelId}/productions/${id}/reject`, { method: "POST", body: JSON.stringify({ notes: notes || "" }) });
    await load();
  }, [state, load]);

  const createChannel = useCallback(async (draft) => {
    const body = {
      name: draft.name,
      slug: draft.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
      niche_custom: draft.niche || undefined,
      description: draft.description || "",
      mode_id: draft.modeId || "stock_slideshow",
      cost_mode: draft.dryRun ? "$0" : "standard",
      brand: {
        tone: draft.tone || "Calm & precise",
        voice: draft.voice || "",
        pillars: draft.pillars || [],
        bannedTopics: draft.bannedTopics || [],
        cta: draft.cta || "",
      },
      gates: {
        approvalRequired: draft.approvalRequired !== false,
        aiDisclosure: "auto",
      },
      monthly_budget_cap: Number(draft.monthlyBudgetCap) || 50,
      per_video_cap: Number(draft.perVideoCap) || 1.5,
      dry_run: !!draft.dryRun,
      formats: (draft.formats || []).map((f) => ({
        format: f.format,
        max_duration_seconds: f.format === "long" ? 600 : 45,
        aspect_ratio: f.format === "long" ? "16:9" : "9:16",
        videos_per_week: Number(f.videosPerWeek) || 3,
        publish_windows: f.publishWindows || ["09:00"],
        targets: f.platforms || ["youtube"],
      })),
    };
    const res = await api("/api/channels", { method: "POST", body: JSON.stringify(body) });
    await load();
    return mapChannel(res.channel || res);
  }, [load]);

  const updateChannel = useCallback(async (id, patch) => {
    // operatorPaused lives INSIDE strategy (the operator page's pause toggle
    // merges it into the same patch); it reaches the server as
    // strategy.operatorPaused and reloads with the channel.
    if (patch.operatorPaused !== undefined && patch.strategy === undefined) {
      const channel = state?.channels.find((c) => c.id === id);
      patch = { strategy: { ...(channel?.strategy || {}), operatorPaused: patch.operatorPaused } };
    }
    const body = {};
    if (patch.name !== undefined) body.name = patch.name;
    if (patch.description !== undefined) body.description = patch.description;
    if (patch.timezone !== undefined) body.timezone = patch.timezone;
    if (patch.niche !== undefined) { body.niche_custom = patch.niche; }
    if (patch.monthlyBudgetCap !== undefined) body.monthly_budget_cap = patch.monthlyBudgetCap;
    if (patch.perVideoCap !== undefined) body.per_video_cap = patch.perVideoCap;
    if (patch.dryRun !== undefined) body.dry_run = patch.dryRun;
    if (patch.status !== undefined) body.status = patch.status === "live" ? "active" : patch.status === "paused" ? "paused" : patch.status;
    if (patch.costMode !== undefined) body.cost_mode = patch.costMode === "zero" ? "$0" : "standard";
    if (patch.brand !== undefined) body.brand = patch.brand;
    if (patch.gates !== undefined) body.gates = patch.gates;
    // strategy/audience/success_metric are server columns (migration 015);
    // the operator page's whole card writes through here
    if (patch.strategy !== undefined) body.strategy = patch.strategy;
    if (patch.audience !== undefined) body.audience = patch.audience;
    if (patch.successMetric !== undefined) body.success_metric = patch.successMetric;
    // the channel settings page saves the whole draft: formats + gates land
    // in the same PATCH (the API upserts format rows and targets)
    if (patch.formats !== undefined) body.formats = patch.formats.map((f) => ({
      format: f.format,
      enabled: f.enabled !== false,
      max_duration_seconds: Number(f.maxDurationSeconds) || (f.format === "long" ? 600 : 45),
      aspect_ratio: f.aspectRatio || (f.format === "long" ? "16:9" : "9:16"),
      videos_per_week: Number(f.videosPerWeek) || 3,
      publish_windows: f.publishWindows || [],
      targets: f.platforms || [],
    }));
    const res = await api(`/api/channels/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    await load();
    return res.channel ? mapChannel(res.channel) : undefined;
  }, [load]);

  const startImport = useCallback(async ({ url, cuts, channelId }) => {
    const res = await api("/api/clips", {
      method: "POST",
      body: JSON.stringify({ url, channelId, count: cuts }),
    });
    await load();
    return { id: res.id, sourceUrl: url, channelId, status: "queued" };
  }, [load]);

  // File upload path: one streaming request — the file is the body, options
  // ride in x-clip-* headers (the backend sniffs magic bytes and starts the
  // import in the same call; no second POST needed).
  const uploadClip = useCallback(async ({ file, cuts, channelId }) => {
    const res = await api(`/api/clips/upload?channelId=${encodeURIComponent(channelId)}`, {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-filename": encodeURIComponent(file.name),
        "x-clip-count": String(cuts || 5),
      },
      body: file,
    });
    await load();
    return { id: res.id || res.importId, channelId, status: "queued", ...(res.import || {}), ...res };
  }, [load]);

  const createJob = useCallback(async ({ channelId, topic, format = "short", script: _script = "" }) => {
    const res = await api(`/api/channels/${channelId}/generate`, {
      method: "POST",
      body: JSON.stringify({ topic, format }),
    });
    await load();
    return { id: res.generationJobId, channelId, topic, format };
  }, [load]);

  const addIdea = useCallback(async (idea) => {
    const res = await api(`/api/channels/${idea.channelId}/ideas`, {
      method: "POST",
      body: JSON.stringify({ title: idea.title, angle: idea.angle || "", sourceUrl: idea.sourceUrl || null }),
    }).catch(() => null);
    const record = {
      id: res?.id || uid("idea"),
      status: "backlog",
      createdAt: new Date().toISOString(),
      ...idea,
    };
    setState((prev) => prev && ({ ...prev, ideas: [record, ...(prev.ideas || [])] }));
    return record;
  }, []);

  const updateIdea = useCallback(async (id, patch) => {
    // optimistic: the calendar page toggles "planned" chips quickly
    setState((prev) => prev && ({
      ...prev,
      ideas: (prev.ideas || []).map((i) => (i.id === id ? { ...i, ...patch } : i)),
    }));
    const idea = state?.ideas.find((i) => i.id === id);
    if (!idea) return;
    const body = {};
    if (patch.title !== undefined) body.title = patch.title;
    if (patch.angle !== undefined) body.angle = patch.angle;
    if (patch.status !== undefined) body.status = patch.status === "planned" ? "planned" : patch.status;
    try {
      await api(`/api/channels/${idea.channelId}/ideas/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    } catch {
      await load(); // roll the optimistic change back to server truth
    }
  }, [state, load]);

  const deleteIdea = useCallback(async (id) => {
    const idea = state?.ideas.find((i) => i.id === id);
    setState((prev) => prev && ({ ...prev, ideas: (prev.ideas || []).filter((i) => i.id !== id) }));
    if (!idea) return;
    try {
      await api(`/api/channels/${idea.channelId}/ideas/${id}`, { method: "DELETE" });
    } catch {
      await load();
    }
  }, [state, load]);

  const updateComment = useCallback(async (id, patch) => {
    const comment = state?.comments.find((c) => c.id === id);
    if (!comment) return;
    if (patch.suggestedReply !== undefined) {
      await api(`/api/channels/${comment.channelId}/engagement/comments/${id}/reply`, {
        method: "POST", body: JSON.stringify({ text: patch.suggestedReply }),
      });
    } else if (patch.replied === true) {
      await api(`/api/channels/${comment.channelId}/engagement/comments/${id}/approve`, { method: "POST" });
    } else if (patch.rejected === true) {
      await api(`/api/channels/${comment.channelId}/engagement/comments/${id}/reject`, { method: "POST" });
    }
    await load();
  }, [state, load]);

  const updateSettings = useCallback(async (patch) => {
    // optimistic, then server-truth (nested prefs merge one level server-side)
    setState((prev) => {
      if (!prev) return prev;
      const next = { ...(prev.settings || {}), ...patch };
      for (const k of ["notifications", "retention"]) {
        if (patch[k]) next[k] = { ...(prev.settings?.[k] || {}), ...patch[k] };
      }
      return { ...prev, settings: next };
    });
    try {
      const res = await api("/api/workspace", { method: "PATCH", body: JSON.stringify(patch) });
      if (res?.settings) setState((prev) => prev && { ...prev, settings: res.settings });
    } catch { /* server unavailable — the optimistic copy stands */ }
  }, []);

  // publish queue edits (review page's "queue" tab)
  const rescheduleTarget = useCallback(async (productionId, targetId, scheduledFor) => {
    const p = state?.productions.find((x) => x.id === productionId);
    if (!p) return;
    await api(`/api/channels/${p.channelId}/productions/${productionId}/targets/${targetId}`, {
      method: "PATCH", body: JSON.stringify({ scheduledFor }),
    });
    await load();
  }, [state, load]);

  const cancelTarget = useCallback(async (productionId, targetId) => {
    const p = state?.productions.find((x) => x.id === productionId);
    if (!p) return;
    await api(`/api/channels/${p.channelId}/productions/${productionId}/targets/${targetId}`, {
      method: "DELETE",
    });
    await load();
  }, [state, load]);

  const actions = useMemo(
    () => ({
      setActiveChannel: setActiveChannelId,
      approve,
      reject,
      createChannel,
      updateChannel,
      startImport,
      uploadClip,
      createJob,
      addIdea,
      updateIdea,
      deleteIdea,
      updateComment,
      updateSettings,
      rescheduleTarget,
      cancelTarget,
    }),
    [approve, reject, createChannel, updateChannel, startImport, uploadClip, createJob, addIdea, updateIdea, deleteIdea, updateComment, updateSettings, rescheduleTarget, cancelTarget],
  );

  const value = useMemo(
    () => ({ state: state || {}, ready, activeChannelId, ...actions }),
    [state, ready, activeChannelId, actions],
  );

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[hsl(var(--primary))]" />
          Loading studio
        </div>
      </div>
    );
  }

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

function daysAgoISO(n) {
  const d = new Date(Date.now() - n * 86400_000);
  return d.toISOString().slice(0, 10);
}
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function useStudio() {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside StudioProvider");
  return ctx;
}
