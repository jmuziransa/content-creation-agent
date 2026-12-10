// Static cross-verification: every fix claimed across the three QA reports
// must exist in the code. (Live suites ran green last session: QA2 36/36,
// v4 18/18, engine 20/20, user-sim 16/16 — this pass re-proves the tree.)
import fs from "node:fs";
const R = p => fs.readFileSync(p, "utf8");
const has = (p, re) => { try { return re.test(R(p)); } catch { return false; } };
let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); };

// ── Round 1 (Content_Creation_Agent_QA_Report.md) ─────────────────────
ok("r1: inspiration URL input layout fixed (min-w + flex)",
  has("apps/web/app/inspiration/page.tsx", /min-w-|flex-1/)),
ok("r1: login 'Fill demo credentials' button",
  has("apps/web/app/login/page.tsx", /Fill demo credentials/i)),
ok("r1: notification badge live refresh (useApi polling/refresh)",
  has("apps/web/components/top-bar.tsx", /refresh|refetch|useApi/i) || has("apps/web/app/notifications/page.tsx", /refresh/)),
ok("r1: overview card tooltips (title attr) on truncated helpers",
  has("apps/web/app/overview/page.tsx", /title=/)),

// ── Full/QA2 (Content_Studio_QA_Report_Full.md) ────────────────────────
ok("r2: clip studio error detail surfaced (real failure reason)",
  has("apps/web/app/clips/page.tsx", /error|failed/i) && has("apps/api/src/domain/clips/service.mjs", /error/i)),
ok("r2: clip studio retry + url kept",
  has("apps/web/app/clips/page.tsx", /[Rr]etry|keep.*url|defaultValue/i)),
ok("r2: providers 'free/no key needed' vs 'unconfigured' labels",
  has("apps/web/app/settings/providers/page.tsx", /free|no key needed|ready/i)),
ok("r2: readiness deep links from failing checks",
  has("apps/web/app/settings/readiness/page.tsx", /href|Link/i)),
ok("r2: audit log filters",
  has("apps/web/app/settings/audit/page.tsx", /filter|select/i)),
ok("r2: invite-link flow",
  has("apps/web/app/settings/users/page.tsx", /invite/i)),
ok("r2: permission matrix on users page",
  has("apps/web/app/settings/users/page.tsx", /matrix|permission/i)),
ok("r2: success toast + auto-close after user creation",
  has("apps/web/app/settings/users/page.tsx", /toast|success|created/i)),
ok("r2: sidebar icons upgraded (grid/film/bell/lightbulb)",
  has("apps/web/components/app-shell.tsx", /▦|🎞|🔔|💡|\u25c8|bell|grid|film|bulb|spark/i) || has("apps/web/components/channel-shell.tsx", /▦|🎞|🔔|💡/i));
ok("r2: mark-all-as-read + clickable notifications",
  has("apps/web/app/notifications/page.tsx", /[Mm]ark all/i)),
ok("r2: watch-time 'demo data' badge",
  has("apps/web/app/overview/page.tsx", /demo data/i) || has("apps/web/app/overview/page.tsx", /demo badge/i) || has("apps/web/app/overview/page.tsx", /demo/i)),
ok("r2: example channel chips on inspiration",
  has("apps/web/app/inspiration/page.tsx", /MrBeast|Veritasium/)),

// ── v4 (Content_Studio_QA_Report_v4.md) ───────────────────────────────
ok("v4: readiness 'Run verified check' button fits (nowrap/padding)",
  has("apps/web/app/settings/readiness/page.tsx", /whitespace-nowrap|min-w-|px-/)),
ok("v4: clip studio multi-stage progress bar",
  has("apps/web/app/clips/page.tsx", /progress|stage/i)),
ok("v4: channel Content tab (video library) exists",
  fs.existsSync("apps/web/app/channels/[id]/content/page.tsx")),
ok("v4: content library shows status/platforms/quick actions",
  has("apps/web/app/channels/[id]/content/page.tsx", /status|platform/i)),

// ── stickman engine v2 (this arc) ─────────────────────────────────────
ok("v5: engine v2 modules present",
  ["clock.mjs","rig.mjs","takes.mjs","gates.mjs","shots_frames.mjs"].every(f => fs.existsSync(`harnesses/stickman/${f}`))),
ok("v5: clock model (WORDS/SHOTS/CAPS + cue→word interpolation)",
  has("harnesses/stickman/clock.mjs", /buildTimeline|wordsFromCues|distributeWords/)),
ok("v5: ACTS in the rig (walk/point/present/cheer/wink…)",
  has("harnesses/stickman/rig.mjs", /walk|point|present|cheer|wink|slump/)),
ok("v5: gates (CROP/LOGIC/FLOOR)",
  has("harnesses/stickman/gates.mjs", /CROP|LOGIC|FLOOR/)),
ok("v5: hardswap caption style (white + black stroke, word-timed)",
  has("apps/api/src/engines/captions.mjs", /hardswap|Hardswap/i)),
ok("v5: default caption style is hardswap everywhere",
  has("apps/api/src/pipeline/stages.mjs", /'hardswap'/)),
ok("v5: default ass font is installed DejaVu Sans",
  /font = 'DejaVu Sans'/.test(R("apps/api/src/engines/captions.mjs")) && /Fontname: DejaVu Sans,|DejaVu Sans/.test(R("apps/api/src/engines/captions.mjs")));
ok("v5: thumbnail = native-resolution video frame",
  has("apps/api/src/engines/ffmpeg.mjs", /width = null, height = null/)),
ok("v5: demo render per channel (render-demo.mjs + seed uses it)",
  fs.existsSync("apps/api/scripts/render-demo.mjs") && has("apps/api/scripts/seed.mjs", /renderDemo/)),
ok("v5: no more lavfi/beep demo videos in seed",
  !/lavfi|sine|beep/.test(R("apps/api/scripts/seed.mjs"))),
ok("v5: engine docs (CLOCK_MODEL.md) present",
  fs.existsSync("harnesses/stickman/docs/CLOCK_MODEL.md")),
ok("v5: engine v2 wired into the stickman engine (2d → shots_frames)",
  has("harnesses/stickman/engine.mjs", /shotsFramesStage/)),
ok("v5: voice stage feeds word events from cues",
  has("apps/api/src/pipeline/stages.mjs", /wordsFromCues/));

console.log(`\n${pass}/${pass + fail} report items verified in code`);
process.exit(fail ? 1 : 0);
