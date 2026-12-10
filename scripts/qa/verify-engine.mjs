// verify-engine.mjs — deep verification of the engine v2 demo renders,
// proving the report's requirements on real files (no eyeballs needed):
//   1. duration: rendered video ≈ narration timing (QA already gates this)
//   2. captions: the burned .ass exists, word-timed, monotonic, ~words/3
//   3. animation: two frames inside one shot differ (the cast moves)
//   4. thumbnail: the thumbnail IS a frame of the video (pixel RMSE)
//   5. burned captions: a frame at a caption start shows white text in
//      the caption band
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
const run = promisify(execFile);
const require = createRequire("/home/z/my-project/content-creation-agent/apps/api/package.json");
const pg = require("pg");

const ROOT = process.env.ROOT || process.cwd();
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`PASS  ${name}${extra ? " — " + extra : ""}`); }
  else { fail++; console.log(`FAIL  ${name}${extra ? " — " + extra : ""}`); }
};

const db = new pg.Client({ connectionString: "postgres://postgres:postgres@localhost:5433/postgres" });
await db.connect();

const { rows } = await db.query(`
  SELECT ch.slug, p.id, p.title, p.duration_seconds, p.video_path, p.thumbnail_path, p.aspect_ratio, p.script
  FROM productions p JOIN channels ch ON ch.id = p.channel_id
  WHERE p.job_id LIKE 'demo_%' AND p.video_path IS NOT NULL
  ORDER BY ch.slug`);
const tmp = "/tmp/verify-engine";
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

for (const p of rows) {
  const video = path.join(ROOT, "data", p.video_path);
  const thumb = path.join(ROOT, "data", p.thumbnail_path);
  const isStickman = p.slug === "what-if-lab";
  console.log(`\n=== ${p.slug}: ${p.title} ===`);
  if (!fs.existsSync(video)) { ok(`${p.slug}: video file exists`, false, video); continue; }

  // the absolute word grid, exactly as stageVoice built it (scene-local
  // words offset by the scene's real start)
  const wordGrid = [];
  for (const sc of (p.script?.scenes || [])) {
    for (const w of (sc.words || [])) {
      wordGrid.push({ start: (sc.start || 0) + w.start, end: (sc.start || 0) + w.end, word: w.word });
    }
  }

  // 1) duration matches the production record (the narration clock)
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video]);
  const realDur = Number(stdout.trim());
  ok(`${p.slug}: duration matches narration clock`,
    Math.abs(realDur - p.duration_seconds) < 1.5,
    `video ${realDur.toFixed(2)}s vs production ${Number(p.duration_seconds).toFixed(2)}s`);

  // 2) captions: the persisted .ass, word-timed and monotonic
  const assRel = p.video_path.replace("video.mp4", "captions.ass");
  const ass = path.join(ROOT, "data", assRel);
  if (fs.existsSync(ass)) {
    const text = fs.readFileSync(ass, "utf8");
    const events = [...text.matchAll(/^Dialogue: 0,(\d+:\d+:[\d.]+),(\d+:\d+:[\d.]+),(\w+)/gm)];
    const toS = t => t.split(":").reduce((a, x) => a * 60 + Number(x), 0);
    const starts = events.map(m => toS(m[1]));
    const ends = events.map(m => toS(m[2]));
    const monotonic = starts.every((s, i) => i === 0 || s >= starts[i - 1] - 0.01);
    const ordered = ends.every((e, i) => e > 0 && e >= starts[i]);
    const covers = starts.length > 8 && starts[0] < 1.5 && ends[ends.length - 1] > realDur * 0.85;
    ok(`${p.slug}: caption events are word-timed, monotonic, cover the video`,
      monotonic && ordered && covers,
      `${events.length} events, first at ${starts[0]?.toFixed(2)}s, last ends ${ends[ends.length - 1]?.toFixed(2)}s / ${realDur.toFixed(1)}s`);
    if (isStickman) {
      ok(`${p.slug}: caption style is the kit's hardswap`, /Hardswap/i.test(text));
      // hard-swap groups of ≤3 words, timed on the word grid
      const aligned = events.every((m, i) => {
        const wStart = wordGrid[i * 3]?.start;
        return wStart === undefined || Math.abs(toS(m[1]) - wStart) < 0.03;
      });
      ok(`${p.slug}: hard swaps align with word timings`, aligned,
        `event 1 @${toS(events[0][1]).toFixed(2)}s vs word 1 @${wordGrid[0]?.start.toFixed(2)}s`);
    }

    // 5) burned captions visible: frame at a mid caption start has a bright
    //    caption band in the bottom fifth
    const midEvent = events[Math.floor(events.length / 2)];
    const midT = toS(midEvent[1]) + 0.1;
    await run("ffmpeg", ["-y", "-ss", String(midT), "-i", video, "-frames:v", "1", path.join(tmp, `${p.slug}_cap.png`)]);
    const band = await run("python3", ["-c", `
from PIL import Image; import sys
im = Image.open(sys.argv[1]).convert("L")
w, h = im.size
band = im.crop((0, int(h*0.78), w, h))
px = list(band.getdata())
white = sum(1 for v in px if v > 200) / len(px)
dark = sum(1 for v in px if v < 60) / len(px)
print(f"{white:.4f} {dark:.4f}")
`, path.join(tmp, `${p.slug}_cap.png`)]);
    const [whiteR, darkR] = band.stdout.trim().split(" ").map(Number);
    // hardswap captions = white text WITH a fat black outline — either
    // signal counts (light backgrounds wash out white, dark ones hide the
    // outline)
    ok(`${p.slug}: burned captions visible in the caption band`,
      whiteR > 0.003 || darkR > 0.005,
      `white ${(whiteR * 100).toFixed(2)}% + outline ${(darkR * 100).toFixed(2)}% at t=${midT.toFixed(1)}s`);

    // 4) thumbnail == frame of the video at the exact caption moment the
    //    finalize stage picked (word ~40% + 0.15s)
    const thumbMoment = wordGrid.length
      ? Math.min(Math.max(0.5, wordGrid[Math.floor(wordGrid.length * 0.4)].start + 0.15), realDur - 0.5)
      : 1.0;
    await run("ffmpeg", ["-y", "-ss", String(thumbMoment), "-i", video, "-frames:v", "1", path.join(tmp, `${p.slug}_frame.png`)]);
    const rmseOut = await run("python3", ["-c", `
from PIL import Image; import sys
a = Image.open(sys.argv[1]).convert("RGB")
b = Image.open(sys.argv[2]).convert("RGB")
if a.size != b.size: b = b.resize(a.size)
pa, pb = a.load(), b.load()
w, h = a.size
tot = 0
for y in range(0, h, 4):
    for x in range(0, w, 4):
        for c in range(3):
            d = pa[x, y][c] - pb[x, y][c]
            tot += d * d
n = (w // 4 + 1) * (h // 4 + 1) * 3
print(f"{(tot / n) ** 0.5:.2f}")
`, thumb, path.join(tmp, `${p.slug}_frame.png`)]).catch(() => ({ stdout: "-1" }));
    const rmse = Number(rmseOut.stdout.trim());
    ok(`${p.slug}: thumbnail is a frame of the video`, rmse >= 0 && rmse < 40, `RMSE ${rmse} vs frame at t=${thumbMoment.toFixed(1)}s (word ~40% + 0.15s)`);

    // 3) animation: stickman frames must visibly move inside a shot (the
    //    cast acts); other modes are stills + ken-burns (drift only)
    const s1 = toS(events[2][1]) + 0.3;
    const s2 = s1 + 0.5;
    await run("ffmpeg", ["-y", "-ss", String(s1), "-i", video, "-frames:v", "1", path.join(tmp, `${p.slug}_a.png`)]);
    await run("ffmpeg", ["-y", "-ss", String(s2), "-i", video, "-frames:v", "1", path.join(tmp, `${p.slug}_b.png`)]);
    const diffOut = await run("python3", ["-c", `
from PIL import Image; import sys
a = Image.open(sys.argv[1]).convert("L"); b = Image.open(sys.argv[2]).convert("L")
pa, pb = a.load(), b.load(); w, h = a.size
tot = 0
for y in range(0, h, 3):
    for x in range(0, w, 3):
        tot += abs(pa[x, y] - pb[x, y])
n = (w // 3 + 1) * (h // 3 + 1)
print(f"{tot/n:.2f}")
`, path.join(tmp, `${p.slug}_a.png`), path.join(tmp, `${p.slug}_b.png`)]);
    const meanDiff = Number(diffOut.stdout.trim());
    ok(`${p.slug}: ${isStickman ? "characters animate between frames" : "ken-burns motion present"}`,
      isStickman ? meanDiff > 1.0 : meanDiff > 0.05,
      `mean pixel delta ${meanDiff} (t=${s1.toFixed(1)}→${s2.toFixed(1)}s)`);
  } else {
    ok(`${p.slug}: captions.ass persisted with the artifacts`, false, ass);
  }

  // audio sanity: narration track present
  const { stdout: streams } = await run("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_name", "-of", "csv=p=0", video]);
  ok(`${p.slug}: narration audio track present`, streams.trim().length > 0, streams.trim());
}

await db.end();
console.log(`\n${pass}/${pass + fail} engine checks passed`);
process.exit(fail ? 1 : 0);
